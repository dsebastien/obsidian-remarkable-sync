import { describe, expect, test } from 'bun:test'
import { extractTemplateNames, pageSizeFor, parseTemplateReference } from './page-template'
import type { RemarkableDocumentContent } from './remarkable-types'

const ID = '1edba34f-07da-4b0e-98ad-0ca4eedb2b31'

describe('parseTemplateReference', () => {
    test('an id, with or without its orientation, is a template of the cloud', () => {
        expect(parseTemplateReference(`${ID}:p`)).toEqual({ kind: 'cloud', id: ID })
        expect(parseTemplateReference(`${ID}:ls`)).toEqual({ kind: 'cloud', id: ID })
        expect(parseTemplateReference(ID.toUpperCase())).toEqual({ kind: 'cloud', id: ID })
    })

    test('anything else is the file name of a template of the device', () => {
        for (const name of ['P Lines medium', `${ID}.template`, `x${ID}`, '../secret']) {
            expect(parseTemplateReference(name)).toEqual({ kind: 'device', name })
        }
    })
})

describe('extractTemplateNames', () => {
    const content = (value: unknown): RemarkableDocumentContent =>
        value as RemarkableDocumentContent

    test('format 2 has the name on the page entry', () => {
        const names = extractTemplateNames(
            content({
                cPages: {
                    pages: [
                        { id: 'a', template: { value: 'P Lines medium' } },
                        { id: 'b', template: { value: 'Blank' } },
                        { id: 'c' },
                        { id: 'd', template: { value: '' } },
                        { id: 'e', template: { value: 7 } }
                    ]
                }
            }),
            'P Grid small\n'
        )
        expect([...names]).toEqual([['a', 'P Lines medium']])
    })

    test('format 1 has it in .pagedata, by position', () => {
        const names = extractTemplateNames(
            content({ pages: ['a', 'b', 'c', 'd'] }),
            'P Lines medium\r\nBlank\n\nLS Dayplanner'
        )
        expect([...names]).toEqual([
            ['a', 'P Lines medium'],
            ['d', 'LS Dayplanner']
        ])
    })

    test('a .content with odd pages has no templates, and is not an error', () => {
        for (const pages of [{}, 'a', 3, null]) {
            expect(extractTemplateNames(content({ pages }), 'P Lines medium').size).toBe(0)
        }
    })

    test('no file, no names', () => {
        expect(extractTemplateNames(content({ pages: ['a'] }), undefined).size).toBe(0)
        expect(extractTemplateNames(null, 'P Lines medium').size).toBe(0)
    })
})

describe('pageSizeFor', () => {
    const portrait = {
        orientation: 'portrait',
        customZoomPageWidth: 1404,
        customZoomPageHeight: 1872
    }

    test('the page file wins over .content, which is wrong for a real Paper Pro', () => {
        expect(pageSizeFor({ width: 1620, height: 2160 }, portrait)).toEqual({
            width: 1620,
            height: 2160
        })
    })

    test('without a size in the page file, .content decides, then the default', () => {
        const paperPro = { ...portrait, customZoomPageWidth: 1620, customZoomPageHeight: 2160 }
        expect(pageSizeFor(undefined, paperPro)).toEqual({ width: 1620, height: 2160 })
        expect(pageSizeFor(undefined, null)).toEqual({ width: 1404, height: 1872 })
    })

    test('landscape turns an upright sheet on its side, once', () => {
        const landscape = { ...portrait, orientation: 'landscape' }
        const turned = { width: 1872, height: 1404 }
        expect(pageSizeFor(undefined, landscape)).toEqual(turned)
        expect(pageSizeFor(turned, landscape)).toEqual(turned)
    })

    test('an impossible size is a misparse, not a canvas to allocate', () => {
        for (const size of [
            { width: 0, height: 1872 },
            { width: 4_000_000_000, height: 1872 }
        ]) {
            expect(pageSizeFor(size, portrait)).toEqual({ width: 1404, height: 1872 })
        }
    })
})
