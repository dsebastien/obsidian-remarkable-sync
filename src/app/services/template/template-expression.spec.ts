import { describe, expect, test } from 'bun:test'
import { TemplateError, compileExpression } from './template-expression'

const SCOPE = new Map([
    ['templateWidth', 1404],
    ['templateHeight', 1872],
    ['mobileMaxWidth', 1000],
    ['x', 5]
])

const evaluate = (source: string): number => compileExpression(source)(SCOPE)

describe('compileExpression', () => {
    test.each([
        ['67.5', 67.5],
        ['.5', 0.5],
        ['-x', -5],
        ['--x', 5],
        ['2 + 3 * 4', 14],
        ['(2 + 3) * 4', 20],
        ['20 / 2 / 5', 2],
        ['10 - 4 - 3', 3],
        ['120 - 95 + 51', 76],
        ['templateWidth / 2 - templateHeight / 2', -234],
        ['  x  ', 5]
    ])('arithmetic: %s', (source, expected) => {
        expect(evaluate(source)).toBe(expected)
    })

    test.each([
        ['x < 5', 0],
        ['x <= 5', 1],
        ['x == 5', 1],
        ['x != 5', 0],
        ['x > 1 && x < 3', 0],
        ['x < 1 || x > 3', 1],
        ['1 || 0 && 0', 1],
        ['!x', 0],
        ['!0', 1]
    ])('logic: %s', (source, expected) => {
        expect(evaluate(source)).toBe(expected)
    })

    test('a choice, also inside another one', () => {
        expect(evaluate('templateWidth > mobileMaxWidth ? 177.8 : 160')).toBe(177.8)
        expect(evaluate('x > 9 ? 1 : x > 4 ? 2 : 3')).toBe(2)
        expect(evaluate('x < 1 || templateHeight < 1 ? (templateWidth / 2 - 150) : 590')).toBe(590)
    })

    test('the branch that is not taken can name something unknown', () => {
        expect(evaluate('x > 1 ? 7 : onlyOnThePhone')).toBe(7)
    })

    test.each([
        '',
        'x +',
        '(x',
        'x)',
        'x x',
        'x ? 1',
        '1 : 2',
        'x = 5',
        'x; y',
        'a.b',
        'alert("x")',
        'x[0]',
        '5px'
    ])('refuses %p', (source) => {
        expect(() => compileExpression(source)).toThrow(TemplateError)
    })

    test('a value that is no number is an error, not a place to draw at', () => {
        expect(() => evaluate('unknown + 1')).toThrow('Unknown name "unknown"')
        expect(() => evaluate('1 / 0')).toThrow(TemplateError)
        expect(() => evaluate('0 / 0')).toThrow(TemplateError)
    })

    test('a hostile text is refused before it can exhaust the stack', () => {
        expect(() => compileExpression(`${'('.repeat(2000)}1${')'.repeat(2000)}`)).toThrow(
            TemplateError
        )
        expect(() => compileExpression('-'.repeat(3000) + '1')).toThrow(TemplateError)
        expect(() => compileExpression('1+'.repeat(5000) + '1')).toThrow(TemplateError)
    })
})
