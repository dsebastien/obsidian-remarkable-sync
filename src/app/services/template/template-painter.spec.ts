import { describe, expect, test } from 'bun:test'
import { paintTemplate } from './template-painter'
import type { LoadedTemplate } from './template-painter'

type Point = [x: number, y: number]

/** A context that only knows where the corners of a drawn image end up. */
function createContext(): { ctx: OffscreenCanvasRenderingContext2D; corners: Point[] } {
    const corners: Point[] = []
    let toCanvas = (point: Point): Point => point
    const saved: (typeof toCanvas)[] = []
    const then = (next: (point: Point) => Point): void => {
        const before = toCanvas
        toCanvas = (point): Point => before(next(point))
    }
    const ctx = {
        save: (): void => void saved.push(toCanvas),
        restore: (): void => {
            toCanvas = saved.pop() ?? toCanvas
        },
        translate: (dx: number, dy: number): void => then(([x, y]) => [x + dx, y + dy]),
        rotate: (angle: number): void => {
            const [sin, cos] = [Math.round(Math.sin(angle)), Math.round(Math.cos(angle))]
            then(([x, y]) => [x * cos - y * sin, x * sin + y * cos])
        },
        drawImage: (_image: unknown, x: number, y: number, w: number, h: number): void => {
            corners.push(toCanvas([x, y]), toCanvas([x + w, y]), toCanvas([x, y + h]))
        }
    }
    return { ctx: ctx as unknown as OffscreenCanvasRenderingContext2D, corners }
}

/** Where the top left, top right and bottom left corner of an image go. */
function paintImage(size: [number, number], page: [number, number]): Point[] {
    const { ctx, corners } = createContext()
    const loaded: LoadedTemplate = {
        kind: 'image',
        name: 'image',
        image: {} as CanvasImageSource,
        size: { width: size[0], height: size[1] }
    }
    const [width, height] = page
    const view = { left: 0, top: 0, right: width, bottom: 5000 }
    paintTemplate(ctx, loaded, { width, height }, view)
    return corners
}

describe('an image template', () => {
    test('covers the page, and not what was scrolled below it', () => {
        expect(paintImage([1404, 1872], [1620, 2160])).toEqual([
            [0, 0],
            [1620, 0],
            [0, 2160]
        ])
    })

    test('of a landscape page is stored on its side: its left edge becomes the top', () => {
        expect(paintImage([1404, 1872], [1872, 1404])).toEqual([
            [1872, 0],
            [1872, 1404],
            [0, 0]
        ])
    })

    test('that is landscape already is not turned', () => {
        expect(paintImage([1872, 1404], [1872, 1404])[0]).toEqual([0, 0])
    })

    test('that fails to draw leaves the canvas as it was, for the ink', () => {
        const { ctx, corners } = createContext()
        const draw = ctx.drawImage.bind(ctx)
        ctx.drawImage = (): void => {
            throw new Error('broken image')
        }
        const loaded: LoadedTemplate = {
            kind: 'image',
            name: 'image',
            image: {} as CanvasImageSource,
            size: { width: 1404, height: 1872 }
        }
        const view = { left: 0, top: 0, right: 1872, bottom: 1404 }
        expect(() => paintTemplate(ctx, loaded, { width: 1872, height: 1404 }, view)).toThrow()
        draw(loaded.image, 1, 2, 3, 4)
        expect(corners[0]).toEqual([1, 2])
    })
})
