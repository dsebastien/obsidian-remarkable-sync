import { test, expect, describe } from 'bun:test'
import {
    PAGE_RENDERING_UNSUPPORTED_MESSAGE,
    isPageRenderingSupported,
    renderPage,
    renderPageToCanvas
} from './page-renderer.service'
import { PAGE_WIDTH, PAGE_HEIGHT } from '../../domain/rm-constants'
import { PenType, StrokeColor } from '../../domain/notebook'
import type { Page, PageImage, Stroke } from '../../domain/notebook'
import type { PageBackground } from '../template/template-painter'
import { parseVectorTemplate } from '../template/vector-template'

/** Run `body` with `OffscreenCanvas` removed from the global scope. */
function withoutOffscreenCanvas(body: () => void): void {
    const original = Object.getOwnPropertyDescriptor(self, 'OffscreenCanvas')
    Reflect.deleteProperty(self, 'OffscreenCanvas')
    try {
        body()
    } finally {
        if (original) {
            Object.defineProperty(self, 'OffscreenCanvas', original)
        }
    }
}

/** A canvas stub that records what was painted onto it. */
class FakeCtx {
    ops: string[] = []
    /** Every line, as its two ends in canvas pixels */
    lines: [x1: number, y1: number, x2: number, y2: number][] = []
    fillStyle = ''
    private origin = { x: 0, y: 0 }
    private pen = { x: 0, y: 0 }
    private readonly saved: { x: number; y: number }[] = []
    fillRect(): void {
        this.ops.push('fillRect')
    }
    translate(x: number, y: number): void {
        this.origin = { x: this.origin.x + x, y: this.origin.y + y }
        this.ops.push('translate')
    }
    drawImage(): void {
        this.ops.push('drawImage')
    }
    beginPath(): void {}
    moveTo(x: number, y: number): void {
        this.pen = { x: this.origin.x + x, y: this.origin.y + y }
    }
    lineTo(x: number, y: number): void {
        const from = this.pen
        this.moveTo(x, y)
        this.lines.push([from.x, from.y, this.pen.x, this.pen.y])
    }
    stroke(): void {
        this.ops.push('stroke')
    }
    arc(): void {}
    fill(): void {
        this.ops.push('fill')
    }
    save(): void {
        this.saved.push(this.origin)
    }
    restore(): void {
        this.origin = this.saved.pop() ?? this.origin
    }
    set lineWidth(_v: number) {}
    set lineCap(_v: string) {}
    set lineJoin(_v: string) {}
    set strokeStyle(_v: string) {}
    set globalAlpha(_v: number) {}
}

interface CanvasRecord {
    width: number
    height: number
    ctx: FakeCtx
}

/**
 * Swap in stubbed `OffscreenCanvas` / `createImageBitmap` for one async body.
 *
 * `bun test` has neither, which is why the renderer had no coverage and why
 * every finding downstream of the parser passed the full suite.
 */
async function withStubbedCanvas(
    opts: { decode: 'ok' | 'reject' | 'absent'; maxArea?: number },
    body: (canvases: CanvasRecord[]) => Promise<void>
): Promise<void> {
    const canvases: CanvasRecord[] = []
    const originalCanvas = Object.getOwnPropertyDescriptor(self, 'OffscreenCanvas')
    const originalBitmap = Object.getOwnPropertyDescriptor(self, 'createImageBitmap')

    class CanvasStub {
        width: number
        height: number
        ctx = new FakeCtx()
        constructor(width: number, height: number) {
            if (opts.maxArea !== undefined && width * height > opts.maxArea) {
                throw new RangeError('canvas too large')
            }
            this.width = width
            this.height = height
            canvases.push({ width, height, ctx: this.ctx })
        }
        getContext(): FakeCtx {
            return this.ctx
        }
        convertToBlob(): Promise<Blob> {
            return Promise.resolve({
                arrayBuffer: () => Promise.resolve(new ArrayBuffer(16))
            } as unknown as Blob)
        }
    }

    Object.defineProperty(self, 'OffscreenCanvas', {
        value: CanvasStub,
        configurable: true,
        writable: true
    })

    if (opts.decode === 'absent') {
        // Reflect rather than `delete`, which needs a ts-expect-error the
        // repo's rule gate refuses.
        Reflect.deleteProperty(self, 'createImageBitmap')
    } else {
        Object.defineProperty(self, 'createImageBitmap', {
            value:
                opts.decode === 'ok'
                    ? () => Promise.resolve({ close: () => {} })
                    : () => Promise.reject(new Error('corrupt image')),
            configurable: true,
            writable: true
        })
    }

    try {
        await body(canvases)
    } finally {
        if (originalCanvas) Object.defineProperty(self, 'OffscreenCanvas', originalCanvas)
        if (originalBitmap) {
            Object.defineProperty(self, 'createImageBitmap', originalBitmap)
        } else {
            Reflect.deleteProperty(self, 'createImageBitmap')
        }
    }
}

function image(over: Partial<PageImage> = {}): PageImage {
    return {
        assetId: 'asset',
        fileName: 'capture.png',
        x: -100,
        y: 200,
        width: 400,
        height: 300,
        data: new ArrayBuffer(8),
        ...over
    }
}

function stroke(): Stroke {
    return {
        penType: PenType.FinelinerV2,
        color: StrokeColor.Black,
        thickness: 2,
        // Two points so the renderer paints a line; a single point is drawn
        // as a dot via fill() instead.
        points: [
            { x: 0, y: 0, speed: 1, width: 2, direction: 0, pressure: 1 },
            { x: 50, y: 60, speed: 1, width: 2, direction: 0, pressure: 1 }
        ]
    }
}

function page(strokes: Stroke[], images: PageImage[]): Page {
    return { pageId: 'p', pageIndex: 0, strokes, images }
}

describe('isPageRenderingSupported', () => {
    test('is true where OffscreenCanvas exists', () => {
        // Stubbed by `src/test-setup.ts`; bun's runtime has no browser APIs.
        expect(isPageRenderingSupported()).toBe(true)
    })

    test('is false on a webview without OffscreenCanvas', () => {
        // iOS before 16.4. Without this check every page fails to render and
        // the user is told only that "N pages failed to render".
        withoutOffscreenCanvas(() => {
            expect(isPageRenderingSupported()).toBe(false)
        })
    })

    test('the message names the requirement', () => {
        expect(PAGE_RENDERING_UNSUPPORTED_MESSAGE).toContain('16.4')
    })
})

describe('renderPageToCanvas', () => {
    /** A canvas stub rich enough for the blank-page path. */
    class DrawableOffscreenCanvas {
        constructor(
            public width: number,
            public height: number
        ) {}
        getContext(): unknown {
            return { fillStyle: '', fillRect: () => {}, translate: () => {} }
        }
    }

    function withDrawableCanvas<T>(body: () => T): T {
        const original = Object.getOwnPropertyDescriptor(self, 'OffscreenCanvas')
        Object.defineProperty(self, 'OffscreenCanvas', {
            value: DrawableOffscreenCanvas,
            configurable: true,
            writable: true
        })
        try {
            return body()
        } finally {
            if (original) {
                Object.defineProperty(self, 'OffscreenCanvas', original)
            }
        }
    }

    /**
     * Regression: a page written entirely on the keyboard has no strokes, so
     * the stroke bounds came back null and the page was reported as a render
     * FAILURE — a wholly typed notebook synced as "N pages failed to render".
     */
    test('a typed-only page renders as a blank standard page, not a failure', async () => {
        const page: Page = {
            pageId: 'p0',
            pageIndex: 0,
            strokes: [],
            text: {
                items: [
                    {
                        itemId: { author: 1, counter: 10 },
                        leftId: { author: 0, counter: 0 },
                        rightId: { author: 0, counter: 0 },
                        deletedLength: 0,
                        text: 'typed on the keyboard'
                    }
                ],
                styles: [],
                x: 0,
                y: 0,
                width: 936
            }
        }

        await withDrawableCanvas(async () => {
            const canvas = await renderPageToCanvas(page)
            expect(canvas).not.toBeNull()
            expect(canvas!.width).toBe(PAGE_WIDTH)
            expect(canvas!.height).toBe(PAGE_HEIGHT)
        })
    })

    test('a genuinely blank page still renders nothing', async () => {
        const page: Page = { pageId: 'p1', pageIndex: 1, strokes: [] }
        await withDrawableCanvas(async () => {
            expect(await renderPageToCanvas(page)).toBeNull()
        })
    })
})

describe('renderPage with captured images', () => {
    test('writes no image when the only capture fails to decode', async () => {
        // Before this check the page produced a white canvas that the pipeline
        // wrote to the vault and counted as a successful sync.
        await withStubbedCanvas({ decode: 'reject' }, async (canvases) => {
            const result = await renderPage(page([], [image()]), 'png')

            expect(result).toBeNull()
            expect(canvases[0]!.ctx.ops).toEqual(['fillRect'])
        })
    })

    test('writes no image on a device that cannot decode images at all', async () => {
        await withStubbedCanvas({ decode: 'absent' }, async () => {
            expect(await renderPage(page([], [image()]), 'png')).toBeNull()
        })
    })

    test('still renders the handwriting when a capture fails to decode', async () => {
        await withStubbedCanvas({ decode: 'reject' }, async (canvases) => {
            const result = await renderPage(page([stroke()], [image()]), 'png')

            expect(result).not.toBeNull()
            expect(canvases[0]!.ctx.ops).toContain('stroke')
        })
    })

    test('draws the capture beneath the handwriting', async () => {
        await withStubbedCanvas({ decode: 'ok' }, async (canvases) => {
            await renderPage(page([stroke()], [image()]), 'png')
            const ops = canvases[0]!.ctx.ops

            expect(ops.indexOf('drawImage')).toBeLessThan(ops.indexOf('stroke'))
        })
    })

    test('keeps the handwriting when a placement rectangle is absurd', async () => {
        // A misparsed vertex buffer yields a huge but finite float32. Sizing
        // the canvas to it either allocates gigabytes or throws, and throwing
        // dropped the page along with handwriting that rendered fine before.
        await withStubbedCanvas({ decode: 'ok', maxArea: 2 ** 27 }, async (canvases) => {
            const absurd = image({ x: -1e6, y: -1e6, width: 2e6, height: 2e6 })
            const result = await renderPage(page([stroke()], [absurd]), 'png')

            expect(result).not.toBeNull()
            expect(canvases[0]!.width * canvases[0]!.height).toBeLessThanOrEqual(2 ** 27)
            expect(canvases[0]!.ctx.ops).toContain('stroke')
        })
    })

    test('a normal capture page still renders at the standard page size', async () => {
        await withStubbedCanvas({ decode: 'ok' }, async (canvases) => {
            await renderPage(page([], [image()]), 'png')

            expect([canvases[0]!.width, canvases[0]!.height]).toEqual([1404, 1872])
        })
    })
})

describe('renderPage with a background', () => {
    const SHEET = { width: 1620, height: 2160 }
    /** One line across the sheet every 500 units, starting at its top. */
    const ruledWith = (
        height: number,
        failures: unknown[] = [],
        repeat: Record<string, string> = { rows: 'infinite' }
    ): PageBackground => ({
        template: {
            kind: 'vector',
            name: 'ruled',
            template: parseVectorTemplate(
                JSON.stringify({
                    items: [
                        {
                            type: 'group',
                            boundingBox: { width: 'templateWidth', height },
                            repeat,
                            children: [{ type: 'path', data: ['M', 0, 0, 'L', 'parentWidth', 0] }]
                        }
                    ]
                })
            )
        },
        onFailure: (error) => failures.push(error)
    })
    const ruled = ruledWith(500)
    const onSheet = (strokes: Stroke[], images: PageImage[] = []): Page => ({
        ...page(strokes, images),
        template: { name: 'ruled', page: SHEET }
    })
    const strokeTo = (x: number, y: number, from = { x: 0, y: 100 }): Stroke => {
        const base = stroke()
        return {
            ...base,
            points: [
                { ...base.points[0]!, ...from },
                { ...base.points[1]!, x, y }
            ]
        }
    }

    test('the canvas is the whole sheet, and the lines cross all of it', async () => {
        await withStubbedCanvas({ decode: 'ok' }, async (canvases) => {
            await renderPage(onSheet([strokeTo(50, 160)]), 'png', 1, ruled)
            const { width, height, ctx } = canvases[0]!
            expect([width, height]).toEqual([1620, 2160])
            expect(ctx.lines.slice(0, 5)).toEqual([
                [0, 0, 1620, 0],
                [0, 500, 1620, 500],
                [0, 1000, 1620, 1000],
                [0, 1500, 1620, 1500],
                [0, 2000, 1620, 2000]
            ])
        })
    })

    test('white first, then the background, then images, then ink', async () => {
        await withStubbedCanvas({ decode: 'ok' }, async (canvases) => {
            await renderPage(onSheet([stroke()], [image()]), 'png', 1, ruled)
            const { ops } = canvases[0]!.ctx
            expect(ops[0]).toBe('fillRect')
            expect(ops.indexOf('stroke')).toBeLessThan(ops.indexOf('drawImage'))
            expect(ops.lastIndexOf('stroke')).toBeGreaterThan(ops.indexOf('drawImage'))
        })
    })

    test('the background stays under the ink when the canvas grows on every side', async () => {
        await withStubbedCanvas({ decode: 'ok' }, async (canvases) => {
            await renderPage(onSheet([strokeTo(1000, -300), strokeTo(0, 3000)]), 'png', 1, ruled)
            const { width, height, ctx } = canvases[0]!
            expect(width).toBeGreaterThan(2000)
            const top = height - 3000 - 9
            const left = (width - SHEET.width) / 2
            // The line at the top of the sheet is where the ink at y = 0 is.
            expect(ctx.lines).toContainEqual([left, top, left + 1620, top])
            // One line above the sheet, and lines down to the end of the canvas.
            expect(ctx.lines).toContainEqual([left, top - 500, left + 1620, top - 500])
            expect(ctx.lines).toContainEqual([left, top + 3000, left + 1620, top + 3000])
        })
    })

    test('what repeats sideways fills the canvas to both of its edges', async () => {
        await withStubbedCanvas({ decode: 'ok' }, async (canvases) => {
            const sideways = ruledWith(5000, [], { columns: 'infinite' })
            await renderPage(onSheet([strokeTo(1000, 160)]), 'png', 1, sideways)
            const { width, ctx } = canvases[0]!
            const background = ctx.lines.slice(0, -1)
            expect(Math.min(...background.map(([x]) => x))).toBeLessThanOrEqual(0)
            expect(Math.max(...background.map(([, , x]) => x))).toBeGreaterThanOrEqual(width)
        })
    })

    test('a page with only a background is still a blank page', async () => {
        await withStubbedCanvas({ decode: 'ok' }, async (canvases) => {
            expect(await renderPage(onSheet([]), 'png', 1, ruled)).toBeNull()
            expect(canvases).toHaveLength(0)
        })
    })

    test('a background does not hide that nothing else could be drawn', async () => {
        await withStubbedCanvas({ decode: 'reject' }, async () => {
            expect(await renderPage(onSheet([], [image()]), 'png', 1, ruled)).toBeNull()
        })
    })

    test('without a loaded template the page is exactly as before', async () => {
        await withStubbedCanvas({ decode: 'ok' }, async (canvases) => {
            await renderPage(onSheet([stroke()]), 'png')
            await renderPage(page([stroke()], []), 'png')
            const [withName, without] = canvases
            expect([withName!.width, withName!.height]).toEqual([1404, 1872])
            expect(withName!.ctx.ops).toEqual(without!.ctx.ops)
            expect(withName!.ctx.lines).toEqual(without!.ctx.lines)
        })
    })

    test('a background that cannot be drawn costs the page nothing, and is reported', async () => {
        await withStubbedCanvas({ decode: 'ok' }, async (canvases) => {
            const failures: unknown[] = []
            const result = await renderPage(
                onSheet([strokeTo(50, 160)]),
                'png',
                1,
                ruledWith(0.001, failures)
            )
            expect(result).not.toBeNull()
            expect(failures).toHaveLength(1)
            expect(canvases[0]!.ctx.lines).toHaveLength(1)
        })
    })

    test('a sheet too large for the device falls back to the page without it', async () => {
        await withStubbedCanvas({ decode: 'ok', maxArea: 1404 * 1872 }, async (canvases) => {
            const failures: unknown[] = []
            const result = await renderPage(
                onSheet([strokeTo(50, 160)]),
                'png',
                1,
                ruledWith(500, failures)
            )
            expect(result).not.toBeNull()
            expect(failures).toHaveLength(1)
            const last = canvases.at(-1)!
            expect([last.width, last.height]).toEqual([1404, 1872])
        })
    })

    test('the same when the device gives no canvas and no error', async () => {
        await withStubbedCanvas({ decode: 'ok' }, async (canvases) => {
            const stub = self.OffscreenCanvas
            // Too large: a canvas without a context, as the standard allows.
            const sparing = function (width: number, height: number): unknown {
                return width > 1404 ? { getContext: () => null } : new stub(width, height)
            }
            Object.defineProperty(self, 'OffscreenCanvas', { value: sparing, configurable: true })
            const failures: unknown[] = []
            const background = ruledWith(500, failures)
            expect(
                await renderPage(onSheet([strokeTo(50, 160)]), 'png', 1, background)
            ).not.toBeNull()
            expect(failures).toHaveLength(1)
            expect(canvases).toHaveLength(1)
        })
    })

    test('a page that fails without the background too is not blamed on it', async () => {
        await withStubbedCanvas({ decode: 'ok', maxArea: 1 }, async () => {
            const failures: unknown[] = []
            const background = ruledWith(500, failures)
            expect(await renderPage(onSheet([strokeTo(50, 160)]), 'png', 1, background)).toBeNull()
            expect(failures).toEqual([])
        })
    })
})
