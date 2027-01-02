import { describe, expect, test } from 'bun:test'
import { layoutVectorTemplate, parseVectorTemplate } from './vector-template'
import type { TemplateShape, TemplateView } from './vector-template'
import { TemplateError } from './template-expression'

const PAPER_PRO = { width: 1620, height: 2160 }
const RM2 = { width: 1404, height: 1872 }

interface LayoutOptions {
    page?: typeof RM2
    view?: Partial<TemplateView>
}

function layout(
    template: Record<string, unknown>,
    { page = RM2, view }: LayoutOptions = {}
): ReturnType<typeof layoutVectorTemplate> & { unsupported: readonly string[] } {
    const parsed = parseVectorTemplate(JSON.stringify(template))
    const visible = { left: 0, top: 0, right: page.width, bottom: page.height, ...view }
    return {
        ...layoutVectorTemplate(parsed, page, visible, (text) => text.length * 10),
        unsupported: parsed.unsupported
    }
}

/** The first point of every path, which is where a line starts. */
const starts = (shapes: readonly TemplateShape[]): (readonly number[])[] =>
    shapes.map((shape) =>
        'path' === shape.kind ? (shape.commands[0]?.points ?? []) : [shape.x, shape.y]
    )

const line = (...data: unknown[]): Record<string, unknown> => ({
    type: 'path',
    data: ['M', 0, 0, 'L', 'parentWidth', 0, ...data]
})

const group = (
    boundingBox: Record<string, unknown>,
    repeat: Record<string, unknown> | undefined,
    children: unknown[] = [line()]
): Record<string, unknown> => ({
    type: 'group',
    boundingBox,
    ...(repeat ? { repeat } : {}),
    children
})

describe('ruled pages', () => {
    /**
     * The numbers are those of the PDF that a Paper Pro exported for a page on
     * its medium lines: the first line, the step, and lines that run 270 units
     * past each side of the page.
     */
    test('lines land where the export of the device has them', () => {
        const { shapes } = layout(
            {
                constants: [{ limit: 1000 }, { first: 'templateWidth > limit ? 177.8 : 160' }],
                items: [
                    group(
                        {
                            x: 'templateWidth / 2 - templateHeight / 2',
                            y: 'first',
                            width: 'templateHeight',
                            height: 78.7
                        },
                        { rows: 'down' }
                    )
                ]
            },
            { page: PAPER_PRO }
        )

        expect(starts(shapes).slice(0, 3)).toEqual([
            [-270, 177.8],
            [-270, 256.5],
            [-270, 177.8 + 2 * 78.7]
        ])
        expect(shapes).toHaveLength(Math.ceil((2160 - 177.8) / 78.7))
        expect(shapes[0]).toMatchObject({
            commands: [{ op: 'M' }, { op: 'L', points: [1890, 177.8] }],
            stroke: { color: '#c0c0c0', width: 1 }
        })
        expect(shapes[0]).not.toHaveProperty('fill')
    })

    test('a page that was scrolled has lines to its end, and nothing else moves', () => {
        const ruled = {
            items: [group({ y: 100, width: 'templateWidth', height: 50 }, { rows: 'down' }), line()]
        }
        const short = starts(layout(ruled).shapes)
        const long = starts(layout(ruled, { view: { bottom: 4000 } }).shapes)
        expect(long).toHaveLength((4000 - 100) / 50 + 1)
        expect(long.slice(0, short.length - 1)).toEqual(short.slice(0, -1))
        expect(long.at(-1)).toEqual([0, 0])
    })
})

describe('repeat', () => {
    const cell = { x: 100, y: 100, width: 50, height: 50 }
    const view = { left: 0, top: 0, right: 200, bottom: 200 }
    const at = (repeat?: Record<string, unknown>): (readonly number[])[] =>
        starts(layout({ items: [group(cell, repeat)] }, { view }).shapes)

    test('without it, or with 0, a group is drawn once', () => {
        expect(at()).toEqual([[100, 100]])
        expect(at({ rows: 0 })).toEqual([[100, 100]])
    })

    test('down and right go to the edge, up and left come from it', () => {
        expect(at({ rows: 'down' })).toEqual([
            [100, 100],
            [100, 150]
        ])
        expect(at({ columns: 'right' })).toEqual([
            [100, 100],
            [150, 100]
        ])
        expect(at({ rows: 'up' })).toEqual([
            [100, 0],
            [100, 50],
            [100, 100]
        ])
        expect(at({ columns: 'left' })).toEqual([
            [0, 100],
            [50, 100],
            [100, 100]
        ])
    })

    test('infinite covers what the canvas shows, also above and left of the page', () => {
        const all = starts(
            layout(
                { items: [group(cell, { rows: 'infinite', columns: 'infinite' })] },
                { view: { left: -50, top: -50, right: 50, bottom: 50 } }
            ).shapes
        )
        for (const corner of [
            [-50, -50],
            [0, 0]
        ]) {
            expect(all).toContainEqual(corner)
        }
    })

    test('a number is a count, and can come from a constant', () => {
        const { shapes } = layout(
            { constants: [{ n: 2 }], items: [group(cell, { rows: 'n + 1', columns: 2 })] },
            { view }
        )
        expect(shapes).toHaveLength(6)
    })

    test('a cell inside a cell starts at its parent', () => {
        const inner = group({ x: 1, y: 'parentHeight / 2', width: 10, height: 10 }, { columns: 2 })
        const { shapes } = layout({ items: [group(cell, { rows: 2 }, [inner])] }, { view })
        expect(starts(shapes)).toEqual([
            [101, 125],
            [111, 125],
            [101, 175],
            [111, 175]
        ])
    })
})

describe('paint', () => {
    const paint = (style: Record<string, unknown>, constants: unknown[] = []): unknown => {
        const shape = layout({ constants, items: [{ ...line(), ...style }] }).shapes[0]
        return shape && 'path' === shape.kind
            ? { fill: shape.fill, stroke: shape.stroke }
            : undefined
    }

    test('a width alone means black; a fill alone means no outline', () => {
        expect(paint({ strokeWidth: 2 })).toEqual({
            fill: undefined,
            stroke: { color: '#000000', width: 2 }
        })
        expect(paint({ fillColor: '#123456' })).toEqual({ fill: '#123456', stroke: undefined })
        expect(paint({ strokeColor: '#abc', strokeWidth: 3 })).toEqual({
            fill: undefined,
            stroke: { color: '#abc', width: 3 }
        })
    })

    test('a hairline stays visible in an image', () => {
        expect(paint({ strokeColor: '#000000', strokeWidth: 0.5 })).toMatchObject({
            stroke: { width: 1 }
        })
    })

    test('a path without any paint is not drawn', () => {
        expect(paint({ strokeColor: null })).toBeUndefined()
        expect(paint({ strokeWidth: 0 })).toBeUndefined()
    })

    test('a color can be a name', () => {
        expect(paint({ strokeColor: 'foreground', fillColor: 'background' })).toEqual({
            fill: '#ffffff',
            stroke: { color: '#000000', width: 1 }
        })
        expect(paint({ strokeColor: 'accent' }, [{ accent: '#ff0000' }])).toMatchObject({
            stroke: { color: '#ff0000' }
        })
    })
})

describe('text', () => {
    test('sits on its baseline, and knows its own width', () => {
        const { shapes } = layout({
            items: [
                {
                    type: 'text',
                    text: 'Monday',
                    fontSize: 32,
                    bold: true,
                    position: { x: 'templateWidth / 2 - textWidth / 2', y: 152 }
                }
            ]
        })
        expect(shapes).toEqual([
            {
                kind: 'text',
                text: 'Monday',
                font: 'bold 32px "Noto Sans", sans-serif',
                color: '#000000',
                x: 702 - 30,
                y: 152
            }
        ])
    })
})

describe('a file that is not as expected', () => {
    test.each(['', 'no', '[]', 'null', '{}', '{"items":{}}'])('%p is no template', (json) => {
        expect(() => parseVectorTemplate(json)).toThrow(TemplateError)
    })

    test('a part it does not understand costs that part only', () => {
        const { shapes, unsupported, skipped } = layout({
            constants: [{ bad: 'a b' }, 'junk'],
            items: [
                { type: 'hologram' },
                { type: 'path', data: ['Q', 1, 2, 3, 4] },
                { type: 'path', data: ['M', 1] },
                { type: 'path', data: ['M', 'nowhere', 0] },
                null,
                line()
            ]
        })
        expect(shapes).toHaveLength(1)
        expect(unsupported).toHaveLength(5)
        expect(skipped).toEqual(['Unknown name "nowhere" in "nowhere"'])
    })

    test('a part can be hidden', () => {
        const items = [
            { ...line(), visible: 'templateWidth < 1000' },
            { ...line(), visible: false },
            { ...line(), visible: 'templateWidth > 1000' }
        ]
        expect(layout({ items }).shapes).toHaveLength(1)
    })

    test('an absurd number of shapes stops, instead of freezing Obsidian', () => {
        const dense = group({ width: 0.001, height: 0.001 }, { rows: 'down', columns: 'right' })
        const counted = group({ width: 1, height: 1 }, { rows: 1e12 }, [])
        const longPath = ['M', 0, 0, ...Array.from({ length: 20_000 }, () => ['L', 1, 1]).flat()]
        const heavy = group({ width: 1, height: 1 }, { rows: 1000 }, [
            { type: 'path', data: longPath }
        ])
        const wordy = group({ width: 1, height: 1 }, { rows: 1000 }, [
            { type: 'text', text: 'x'.repeat(20_000) }
        ])
        const long = Array.from({ length: 1000 }, () => '1').join('+')
        const sums = group({ width: 1, height: 1 }, { rows: 100_000 }, [
            { type: 'path', data: ['M', long, long, 'L', long, long] }
        ])
        for (const items of [[dense], [counted], [heavy], [wordy], [sums]]) {
            expect(() => layout({ items })).toThrow('too many shapes')
        }
    })

    test('many constants do not make every cell slower', () => {
        const constants = Array.from({ length: 20_000 }, (_, i) => ({ [`c${i}`]: i }))
        const started = performance.now()
        const { shapes } = layout({
            constants,
            items: [group({ width: 1, height: 1 }, { rows: 20_000 }, [group({}, {}, [line()])])]
        })
        expect(shapes).toHaveLength(20_000)
        expect(performance.now() - started).toBeLessThan(2000)
    })

    test('a dense dot grid still draws on a page of 20 screens', () => {
        const dot = { type: 'path', data: ['M', 0, 0, 'L', 2, 0, 'L', 2, 2, 'L', 0, 2, 'Z'] }
        const dots = group({ width: 30, height: 30 }, { rows: 'down', columns: 'right' }, [dot])
        const view = { bottom: 20 * PAPER_PRO.height }
        expect(layout({ items: [dots] }, { page: PAPER_PRO, view }).shapes).toHaveLength(54 * 1440)
    })

    test('rows without a visible column are not walked through', () => {
        const beside = { x: 5000, width: 10, height: 1e-6 }
        const started = performance.now()
        const { shapes } = layout({
            items: [group(beside, { rows: 'down', columns: 'right' })]
        })
        expect(shapes).toEqual([])
        expect(performance.now() - started).toBeLessThan(1000)
    })

    test('a cell without a size is as large as its parent, never endless', () => {
        const { shapes } = layout({ items: [group({}, { rows: 'down', columns: 'infinite' })] })
        expect(starts(shapes)).toEqual([[0, 0]])
    })
})
