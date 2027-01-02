import type { PageSize } from '../../domain/page-template'
import { TemplateError, compileExpression } from './template-expression'
import type { TemplateExpression, TemplateScope } from './template-expression'

/**
 * The `.template` format of reMarkable OS 3: a JSON tree of groups, paths and
 * texts, whose numbers can be expressions over the size of the page. The same
 * file therefore fits every device, and it draws further down on a page that
 * was scrolled.
 *
 * reMarkable does not document it. What is here was checked against the
 * device's own PDF export of pages on "Lines medium", "Grid medium" and
 * "Checklist": positions, sizes, colours and the text baseline.
 */

/** A point of a path, and the two control points of a curve. */
export type PathCommand =
    | { readonly op: 'M' | 'L'; readonly points: readonly [number, number] }
    | {
          readonly op: 'C'
          readonly points: readonly [number, number, number, number, number, number]
      }
    | { readonly op: 'Z'; readonly points: readonly [] }

/** One thing to draw, in page coordinates: origin top left, y down. */
export type TemplateShape =
    | {
          readonly kind: 'path'
          readonly commands: readonly PathCommand[]
          readonly fill?: string
          readonly stroke?: { readonly color: string; readonly width: number }
      }
    | {
          readonly kind: 'text'
          readonly text: string
          readonly font: string
          readonly color: string
          readonly x: number
          /** The baseline, not the top */
          readonly y: number
      }

/** The part of the page coordinate space that the canvas shows. */
export interface TemplateView {
    readonly left: number
    readonly top: number
    readonly right: number
    readonly bottom: number
}

export type MeasureText = (text: string, font: string) => number

export interface VectorTemplate {
    readonly constants: readonly (readonly [name: string, value: TemplateExpression])[]
    readonly colors: ReadonlyMap<string, string>
    readonly items: readonly Item[]
    /** Parts that this version does not understand, and leaves out */
    readonly unsupported: readonly string[]
}

interface Repeat {
    readonly kind: 'once' | 'count' | 'forward' | 'backward' | 'both'
    readonly count?: TemplateExpression
}

interface BaseItem {
    readonly visible?: TemplateExpression
    /** What one copy of it takes of {@link MAX_WORK}, without its children */
    readonly cost: number
}

interface GroupItem extends BaseItem {
    readonly kind: 'group'
    readonly x: TemplateExpression
    readonly y: TemplateExpression
    readonly width: TemplateExpression
    readonly height: TemplateExpression
    readonly rows: Repeat
    readonly columns: Repeat
    readonly children: readonly Item[]
}

interface PathItem extends BaseItem {
    readonly kind: 'path'
    readonly commands: readonly {
        readonly op: PathCommand['op']
        readonly values: readonly TemplateExpression[]
    }[]
    readonly fill?: string
    readonly stroke?: { readonly color: string; readonly width: TemplateExpression }
}

interface TextItem extends BaseItem {
    readonly kind: 'text'
    readonly text: string
    readonly size: TemplateExpression
    readonly bold: boolean
    readonly color: string
    readonly x: TemplateExpression
    readonly y: TemplateExpression
}

type Item = GroupItem | PathItem | TextItem

/**
 * A line with neither a colour nor a width, which is nearly every ruled line,
 * is light grey in the device's export, so that the ink stands out.
 */
const DEFAULT_LINE_COLOR = '#c0c0c0'
/** A line with a width of its own, and all text. */
const FOREGROUND = '#000000'
const BACKGROUND = '#ffffff'
const DEFAULT_FONT_SIZE = 24
/**
 * The device's export uses 0.5 and lets the PDF reader widen a hairline to one
 * pixel. In an image nobody does, and the line would fade to almost white.
 */
const MIN_LINE_WIDTH = 1

/** The device's own face first, then whatever this system has. */
const FONT_FAMILY = '"Noto Sans", sans-serif'

const PATH_ARGUMENTS: Record<string, number> = { M: 2, L: 2, C: 6, Z: 0 }

const MAX_NESTING = 32
/**
 * The most work in one layout, in units of {@link costOf}. Enough for the
 * densest template known on a page of 20 screens, near the height where a
 * canvas ends. A broken or hostile file, such as one with a step of 0.001,
 * stops here after about two seconds and does not freeze Obsidian.
 */
const MAX_WORK = 2_000_000

type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
    return 'object' === typeof value && null !== value && !Array.isArray(value)
}

function constant(value: number): TemplateExpression {
    return () => value
}

/** A number, or a text that holds an expression. */
function toExpression(value: unknown, fallback?: number): TemplateExpression {
    if ('number' === typeof value && Number.isFinite(value)) return constant(value)
    if ('boolean' === typeof value) return constant(value ? 1 : 0)
    if ('string' === typeof value) return compileExpression(value)
    if (undefined === value && undefined !== fallback) return constant(fallback)
    throw new TemplateError('Expected a number or an expression')
}

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** Undefined when nothing is to be drawn with this colour. */
function toColor(value: unknown, colors: ReadonlyMap<string, string>): string | undefined {
    if (null === value || 'transparent' === value) return undefined
    const color = 'string' === typeof value ? (colors.get(value) ?? value) : ''
    if (!HEX_COLOR.test(color)) throw new TemplateError('Unknown color')
    return color
}

/**
 * Read a `.template` file. Throws a {@link TemplateError} when it is not one.
 *
 * A part with an unknown type, command or value is left out and the rest still
 * draws: a later firmware can add something, and a page with most of its
 * background is better than one without.
 */
export function parseVectorTemplate(json: string): VectorTemplate {
    let root: unknown
    try {
        root = JSON.parse(json)
    } catch {
        throw new TemplateError('The file is not JSON')
    }
    if (!isObject(root) || !Array.isArray(root['items'])) {
        throw new TemplateError('The file has no items')
    }

    const unsupported: string[] = []
    const constants: [string, TemplateExpression][] = []
    const colors = new Map([
        ['foreground', FOREGROUND],
        ['background', BACKGROUND]
    ])
    for (const entry of Array.isArray(root['constants']) ? (root['constants'] as unknown[]) : []) {
        if (!isObject(entry)) continue
        for (const [name, value] of Object.entries(entry)) {
            if ('string' === typeof value && HEX_COLOR.test(value)) {
                colors.set(name, value)
                continue
            }
            try {
                constants.push([name, toExpression(value)])
            } catch (error) {
                unsupported.push(`constant ${name}: ${messageOf(error)}`)
            }
        }
    }

    const parseItems = (items: readonly unknown[], depth: number): Item[] => {
        const parsed: Item[] = []
        for (const item of items) {
            try {
                parsed.push(parseItem(item, depth))
            } catch (error) {
                unsupported.push(messageOf(error))
            }
        }
        return parsed
    }

    const parseItem = (item: unknown, depth: number): Item => {
        if (!isObject(item)) throw new TemplateError('An item is not an object')
        const base = {
            cost: costOf(item),
            ...(undefined === item['visible'] ? {} : { visible: toExpression(item['visible']) })
        }
        switch (item['type']) {
            case 'group': {
                if (depth >= MAX_NESTING) throw new TemplateError('Groups nested too deeply')
                const box = isObject(item['boundingBox']) ? item['boundingBox'] : {}
                const repeat = isObject(item['repeat']) ? item['repeat'] : {}
                const children = Array.isArray(item['children'])
                    ? (item['children'] as unknown[])
                    : []
                return {
                    ...base,
                    kind: 'group',
                    x: toExpression(box['x'], 0),
                    y: toExpression(box['y'], 0),
                    width: toExpression(box['width'], 0),
                    height: toExpression(box['height'], 0),
                    rows: parseRepeat(repeat['rows'], 'down', 'up'),
                    columns: parseRepeat(repeat['columns'], 'right', 'left'),
                    children: parseItems(children, depth + 1)
                }
            }
            case 'path':
                return { ...base, kind: 'path', ...parsePath(item, colors) }
            case 'text': {
                if ('string' !== typeof item['text']) throw new TemplateError('A text has no text')
                const position = isObject(item['position']) ? item['position'] : {}
                return {
                    ...base,
                    kind: 'text',
                    text: item['text'],
                    size: toExpression(item['fontSize'], DEFAULT_FONT_SIZE),
                    bold: true === item['bold'],
                    color: colors.get('foreground') ?? FOREGROUND,
                    x: toExpression(position['x'], 0),
                    y: toExpression(position['y'], 0)
                }
            }
            default:
                throw new TemplateError(`Unknown item type "${String(item['type'])}"`)
        }
    }

    return { constants, colors, items: parseItems(root['items'] as unknown[], 0), unsupported }
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

function parseRepeat(value: unknown, forward: string, backward: string): Repeat {
    switch (value) {
        case undefined:
        case null:
            return { kind: 'once' }
        case forward:
            return { kind: 'forward' }
        case backward:
            return { kind: 'backward' }
        case 'infinite':
            return { kind: 'both' }
        default:
            return { kind: 'count', count: toExpression(value) }
    }
}

function parsePath(
    item: Json,
    colors: ReadonlyMap<string, string>
): Pick<PathItem, 'commands' | 'fill' | 'stroke'> {
    if (!Array.isArray(item['data'])) throw new TemplateError('A path has no data')
    const data = item['data'] as unknown[]
    const commands: PathItem['commands'][number][] = []
    for (let i = 0; i < data.length;) {
        const op = data[i]
        const count = 'string' === typeof op ? PATH_ARGUMENTS[op] : undefined
        if (undefined === count) throw new TemplateError(`Unknown path command "${String(op)}"`)
        const values = data.slice(i + 1, i + 1 + count)
        if (values.length < count) throw new TemplateError('A path ends too early')
        commands.push({ op: op as PathCommand['op'], values: values.map((v) => toExpression(v)) })
        i += 1 + count
    }

    const fill = undefined === item['fillColor'] ? undefined : toColor(item['fillColor'], colors)
    return {
        commands,
        ...(fill ? { fill } : {}),
        ...parseStroke(item, colors, undefined !== fill)
    }
}

/**
 * The outline of a path. A filled shape has one only when it asks for it, and
 * a path that says nothing at all is a ruled line.
 */
function parseStroke(
    item: Json,
    colors: ReadonlyMap<string, string>,
    filled: boolean
): Pick<PathItem, 'stroke'> {
    const hasColor = undefined !== item['strokeColor']
    const hasWidth = undefined !== item['strokeWidth']
    if (!hasColor && !hasWidth) {
        return filled
            ? {}
            : { stroke: { color: DEFAULT_LINE_COLOR, width: constant(MIN_LINE_WIDTH) } }
    }
    const color = hasColor ? toColor(item['strokeColor'], colors) : FOREGROUND
    return color ? { stroke: { color, width: toExpression(item['strokeWidth'], 1) } } : {}
}

/**
 * Work out everything a template draws on a page.
 *
 * `view` can be larger than the page, since the canvas grows with the ink. The
 * template keeps the size of the page for its own arithmetic, and only what
 * repeats continues past the edge, as on the device.
 *
 * Nothing is drawn here, so a template that fails half way has left no mark.
 * Throws when the template asks for an absurd number of shapes. A part whose
 * numbers make no sense is left out and named in `skipped`.
 */
export function layoutVectorTemplate(
    template: VectorTemplate,
    page: PageSize,
    view: TemplateView,
    measureText: MeasureText
): { shapes: TemplateShape[]; skipped: string[] } {
    const shapes: TemplateShape[] = []
    const skipped = new Set<string>()
    let work = 0
    const charge = (amount: number): void => {
        work += amount
        if (work > MAX_WORK) throw new TemplateLimitError('The template draws too many shapes')
    }
    /** Run one part; a value that makes no sense costs that part only. */
    const attempt = (part: () => void): void => {
        try {
            part()
        } catch (error) {
            if (!(error instanceof TemplateError) || error instanceof TemplateLimitError)
                throw error
            skipped.add(error.message)
        }
    }

    const names = new Map<string, number>([
        ['templateWidth', page.width],
        ['templateHeight', page.height],
        ['parentWidth', page.width],
        ['parentHeight', page.height],
        // The paper is as wide as the page is tall, centred on the page, so
        // that lines still reach both edges when the device is turned.
        ['paperOriginX', (page.width - page.height) / 2],
        ['paperOriginY', 0]
    ])
    for (const [name, value] of template.constants) {
        attempt(() => names.set(name, value(names)))
    }

    const drawPath = (item: PathItem, scope: TemplateScope, x: number, y: number): void => {
        const commands = item.commands.map(({ op, values }): PathCommand => {
            const points = values.map((v, i) => v(scope) + (0 === i % 2 ? x : y))
            return { op, points } as unknown as PathCommand
        })
        const width = item.stroke?.width(scope) ?? 0
        const stroke =
            item.stroke && width > 0
                ? { color: item.stroke.color, width: Math.max(width, MIN_LINE_WIDTH) }
                : undefined
        if (!item.fill && !stroke) return
        shapes.push({
            kind: 'path',
            commands,
            ...(item.fill ? { fill: item.fill } : {}),
            ...(stroke ? { stroke } : {})
        })
    }

    const drawText = (item: TextItem, scope: TemplateScope, x: number, y: number): void => {
        const font = `${item.bold ? 'bold ' : ''}${item.size(scope)}px ${FONT_FAMILY}`
        const withWidth = extend(scope, { textWidth: measureText(item.text, font) })
        shapes.push({
            kind: 'text',
            text: item.text,
            font,
            color: item.color,
            x: x + item.x(withWidth),
            y: y + item.y(withWidth)
        })
    }

    const drawGroup = (group: GroupItem, scope: TemplateScope, x: number, y: number): void => {
        const size = (value: number, parent: string): number =>
            value > 0 ? value : (scope.get(parent) ?? 0)
        const width = size(group.width(scope), 'parentWidth')
        const height = size(group.height(scope), 'parentHeight')
        const left = x + group.x(scope)
        const top = y + group.y(scope)
        const rows = repetitions(group.rows, scope, top, height, view.top, view.bottom)
        const columns = repetitions(group.columns, scope, left, width, view.left, view.right)
        if (rows.last < rows.first || columns.last < columns.first) return
        const inner = extend(scope, { parentWidth: width, parentHeight: height })

        for (let row = rows.first; row <= rows.last; row++) {
            for (let column = columns.first; column <= columns.last; column++) {
                charge(1)
                drawItems(group.children, inner, left + column * width, top + row * height)
            }
        }
    }

    const drawItems = (
        items: readonly Item[],
        scope: TemplateScope,
        x: number,
        y: number
    ): void => {
        for (const item of items) {
            charge(item.cost)
            attempt(() => {
                if (item.visible && 0 === item.visible(scope)) return
                if ('group' === item.kind) drawGroup(item, scope, x, y)
                else if ('path' === item.kind) drawPath(item, scope, x, y)
                else drawText(item, scope, x, y)
            })
        }
    }

    drawItems(template.items, names, 0, 0)
    return { shapes, skipped: [...skipped] }
}

/** So many characters of an expression take about as long as one point. */
const CHARACTERS_PER_UNIT = 8

/**
 * The work in one copy of an item: one for itself, one for every value, and
 * more for long texts, which are either drawn or worked out. The children of a
 * group are items of their own.
 */
function costOf(item: Json): number {
    const weigh = (value: unknown): number => {
        if ('string' === typeof value) return 1 + value.length / CHARACTERS_PER_UNIT
        if (Array.isArray(value)) return (value as unknown[]).reduce<number>(add, 0)
        return isObject(value) ? Object.values(value).reduce<number>(add, 0) : 1
    }
    const add = (sum: number, value: unknown): number => sum + weigh(value)
    const { children: _children, ...own } = item
    return 1 + weigh(own)
}

/** A scope with some names of its own. It does not copy, since a cell needs one. */
function extend(scope: TemplateScope, own: Readonly<Record<string, number>>): TemplateScope {
    return { get: (name) => (Object.hasOwn(own, name) ? own[name] : scope.get(name)) }
}

/** Ends the whole layout, unlike any other {@link TemplateError}. */
class TemplateLimitError extends TemplateError {}

/** Which copies of a cell to draw: 0 is where the group is, -1 the one before. */
function repetitions(
    repeat: Repeat,
    scope: TemplateScope,
    start: number,
    step: number,
    viewStart: number,
    viewEnd: number
): { first: number; last: number } {
    if (repeat.count) {
        return { first: 0, last: Math.max(1, Math.trunc(repeat.count(scope))) - 1 }
    }
    if ('once' === repeat.kind || step <= 0) return { first: 0, last: 0 }
    const before = Math.floor((viewStart - start) / step)
    const after = Math.ceil((viewEnd - start) / step) - 1
    return {
        first: 'forward' === repeat.kind ? 0 : Math.min(0, before),
        last: 'backward' === repeat.kind ? 0 : after
    }
}
