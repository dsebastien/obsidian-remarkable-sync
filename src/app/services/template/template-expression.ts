/** The names an expression can use, with their values. */
export type TemplateScope = Pick<ReadonlyMap<string, number>, 'get'>

/** A compiled expression. Throws a {@link TemplateError} when it has no value. */
export type TemplateExpression = (scope: TemplateScope) => number

/** A template, or a part of one, that cannot be understood or drawn. */
export class TemplateError extends Error {
    override readonly name = 'TemplateError'
}

/** Real expressions are a line long; these only stop a hostile file. */
const MAX_SOURCE_LENGTH = 4096
const MAX_DEPTH = 64

const TOKEN = /\s*(?:(\d+\.?\d*|\.\d+)|([A-Za-z_]\w*)|(<=|>=|==|!=|&&|\|\||[-+*/<>!?:()]))/y

type BinaryOperator = (left: number, right: number) => number

/** Binary operators from the loosest to the tightest. */
const PRECEDENCE: readonly ReadonlyMap<string, BinaryOperator>[] = [
    new Map([['||', (a, b): number => (0 !== a || 0 !== b ? 1 : 0)]]),
    new Map([['&&', (a, b): number => (0 !== a && 0 !== b ? 1 : 0)]]),
    new Map<string, BinaryOperator>([
        ['==', (a, b): number => (a === b ? 1 : 0)],
        ['!=', (a, b): number => (a !== b ? 1 : 0)]
    ]),
    new Map<string, BinaryOperator>([
        ['<', (a, b): number => (a < b ? 1 : 0)],
        ['>', (a, b): number => (a > b ? 1 : 0)],
        ['<=', (a, b): number => (a <= b ? 1 : 0)],
        ['>=', (a, b): number => (a >= b ? 1 : 0)]
    ]),
    new Map<string, BinaryOperator>([
        ['+', (a, b): number => a + b],
        ['-', (a, b): number => a - b]
    ]),
    new Map<string, BinaryOperator>([
        ['*', (a, b): number => a * b],
        ['/', (a, b): number => a / b]
    ])
]

interface Token {
    readonly kind: 'number' | 'name' | 'operator'
    readonly text: string
}

function tokenize(source: string): Token[] {
    if (source.length > MAX_SOURCE_LENGTH) {
        throw new TemplateError('Expression too long')
    }
    const text = source.trimEnd()
    const tokens: Token[] = []
    TOKEN.lastIndex = 0
    while (TOKEN.lastIndex < text.length) {
        const start = TOKEN.lastIndex
        const match = TOKEN.exec(text)
        if (!match) {
            throw new TemplateError(`Unexpected character at ${start} in "${source}"`)
        }
        const [, number, name, operator] = match
        if (undefined !== number) tokens.push({ kind: 'number', text: number })
        else if (undefined !== name) tokens.push({ kind: 'name', text: name })
        else tokens.push({ kind: 'operator', text: operator! })
    }
    return tokens
}

/**
 * Compile an expression of a template, such as
 * `templateWidth > 1000 ? 177.8 : 160`.
 *
 * The language is arithmetic, comparisons, `&&`, `||`, `!`, `? :` and
 * parentheses over numbers and names; a comparison gives 1 or 0. It looks like
 * JavaScript but is never run as JavaScript: the text comes from a file, so it
 * is parsed here and can do nothing else.
 */
export function compileExpression(source: string): TemplateExpression {
    const tokens = tokenize(source)
    let position = 0
    let depth = 0

    const fail = (): never => {
        throw new TemplateError(`Invalid expression "${source}"`)
    }
    const accept = (operator: string): boolean => {
        const token = tokens[position]
        if ('operator' !== token?.kind || operator !== token.text) return false
        position++
        return true
    }
    const nested = <T>(parse: () => T): T => {
        if (++depth > MAX_DEPTH) throw new TemplateError('Expression nested too deeply')
        const result = parse()
        depth--
        return result
    }

    function parsePrimary(): TemplateExpression {
        if (accept('(')) {
            const inner = nested(parseConditional)
            return accept(')') ? inner : fail()
        }
        const token = tokens[position++]
        if ('number' === token?.kind) {
            const value = Number(token.text)
            return () => value
        }
        if ('name' === token?.kind) {
            const name = token.text
            return (scope) => {
                const value = scope.get(name)
                if (undefined === value) {
                    throw new TemplateError(`Unknown name "${name}" in "${source}"`)
                }
                return value
            }
        }
        return fail()
    }

    function parseUnary(): TemplateExpression {
        if (accept('-')) {
            const operand = nested(parseUnary)
            return (scope) => -operand(scope)
        }
        if (accept('+')) return nested(parseUnary)
        if (accept('!')) {
            const operand = nested(parseUnary)
            return (scope) => (0 === operand(scope) ? 1 : 0)
        }
        return parsePrimary()
    }

    function parseBinary(level: number): TemplateExpression {
        const operators = PRECEDENCE[level]
        if (!operators) return parseUnary()

        let left = parseBinary(level + 1)
        for (;;) {
            const token = tokens[position]
            const apply = 'operator' === token?.kind ? operators.get(token.text) : undefined
            if (!apply) return left
            position++
            const leftOperand = left
            const rightOperand = parseBinary(level + 1)
            left = (scope) => apply(leftOperand(scope), rightOperand(scope))
        }
    }

    function parseConditional(): TemplateExpression {
        const condition = parseBinary(0)
        if (!accept('?')) return condition
        const whenTrue = nested(parseConditional)
        if (!accept(':')) return fail()
        const whenFalse = nested(parseConditional)
        // Only the chosen branch is evaluated: a template can name something
        // that exists on one device only, behind a test for that device.
        return (scope) => (0 !== condition(scope) ? whenTrue(scope) : whenFalse(scope))
    }

    const expression = parseConditional()
    if (position < tokens.length) fail()

    return (scope) => {
        const value = expression(scope)
        if (!Number.isFinite(value)) {
            throw new TemplateError(`"${source}" is not a finite number`)
        }
        return value
    }
}
