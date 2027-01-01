import { test, expect, describe } from 'bun:test'
import {
    parseDocument,
    extractPageAssets,
    extractPageOrder,
    extractSourceDocument,
    extractSourcePageMap
} from './document-parser.service'
import { RM_HEADER, RM_HEADER_LENGTH } from '../../domain/rm-constants'
import type { RemarkableDocumentContent } from '../../domain/remarkable-types'

function toBuffer(text: string): ArrayBuffer {
    return new TextEncoder().encode(text).buffer
}

function createRmHeader(): ArrayBuffer {
    const encoder = new TextEncoder()
    const headerBytes = encoder.encode(RM_HEADER)
    const buffer = new ArrayBuffer(RM_HEADER_LENGTH)
    new Uint8Array(buffer).set(headerBytes)
    return buffer
}

const METADATA = JSON.stringify({
    deleted: false,
    lastModified: '1700000000000',
    lastOpened: '1700000000000',
    lastOpenedPage: 0,
    metadatamodified: false,
    modified: true,
    parent: 'parent-folder-id',
    pinned: false,
    synced: true,
    type: 'DocumentType',
    version: 1,
    visibleName: 'Test Notebook'
})

const CONTENT_WITH_PAGES = JSON.stringify({
    dpiScale: 1,
    fileType: 'notebook',
    fontName: '',
    lastOpenedPage: 0,
    lineHeight: -1,
    margins: 100,
    orientation: 'portrait',
    pageCount: 2,
    pages: ['page-aaa-111', 'page-bbb-222'],
    textAlignment: 'left',
    textScale: 1
})

describe('document-parser', () => {
    test('parses document with metadata and content', () => {
        const files = new Map<string, ArrayBuffer>()
        files.set('docid.metadata', toBuffer(METADATA))
        files.set('docid.content', toBuffer(CONTENT_WITH_PAGES))
        files.set('docid/page-aaa-111.rm', createRmHeader())
        files.set('docid/page-bbb-222.rm', createRmHeader())

        const result = parseDocument(files, 'test-doc-id')

        expect(result).not.toBeNull()
        expect(result!.id).toBe('test-doc-id')
        expect(result!.visibleName).toBe('Test Notebook')
        expect(result!.parent).toBe('parent-folder-id')
        expect(result!.lastModified).toBe('1700000000000')
        expect(result!.pageCount).toBe(2)
        expect(result!.pages.length).toBe(2)
        expect(result!.pages[0]!.pageId).toBe('page-aaa-111')
        expect(result!.pages[1]!.pageId).toBe('page-bbb-222')
    })

    test('returns null when no metadata file', () => {
        const files = new Map<string, ArrayBuffer>()
        files.set('docid.content', toBuffer(CONTENT_WITH_PAGES))

        const result = parseDocument(files, 'test-doc-id')

        expect(result).toBeNull()
    })

    test('falls back to .rm file paths when no content file', () => {
        const files = new Map<string, ArrayBuffer>()
        files.set('docid.metadata', toBuffer(METADATA))
        files.set('docid/abc-def-123.rm', createRmHeader())

        const result = parseDocument(files, 'test-doc-id')

        expect(result).not.toBeNull()
        expect(result!.pageCount).toBe(1)
        expect(result!.pages[0]!.pageId).toBe('abc-def-123')
    })

    test('skips pages with no matching .rm file', () => {
        const content = JSON.stringify({
            ...JSON.parse(CONTENT_WITH_PAGES),
            pages: ['page-exists', 'page-missing']
        })

        const files = new Map<string, ArrayBuffer>()
        files.set('docid.metadata', toBuffer(METADATA))
        files.set('docid.content', toBuffer(content))
        files.set('docid/page-exists.rm', createRmHeader())

        const result = parseDocument(files, 'test-doc-id')

        expect(result).not.toBeNull()
        expect(result!.pageCount).toBe(1)
        expect(result!.pages[0]!.pageId).toBe('page-exists')
    })

    test('returns empty pages when no .rm files present', () => {
        const files = new Map<string, ArrayBuffer>()
        files.set('docid.metadata', toBuffer(METADATA))

        const result = parseDocument(files, 'test-doc-id')

        expect(result).not.toBeNull()
        expect(result!.pageCount).toBe(0)
        expect(result!.pages.length).toBe(0)
    })

    test('returns null on empty file map', () => {
        const files = new Map<string, ArrayBuffer>()

        const result = parseDocument(files, 'test-doc-id')

        expect(result).toBeNull()
    })

    test('uses cPages order over flat pages array', () => {
        const content = JSON.stringify({
            ...JSON.parse(CONTENT_WITH_PAGES),
            pages: ['page-aaa-111', 'page-bbb-222'],
            cPages: {
                pages: [
                    { id: 'page-bbb-222', idx: { value: 'ba' } },
                    { id: 'page-aaa-111', idx: { value: 'bb' } }
                ]
            }
        })

        const files = new Map<string, ArrayBuffer>()
        files.set('docid.metadata', toBuffer(METADATA))
        files.set('docid.content', toBuffer(content))
        files.set('docid/page-aaa-111.rm', createRmHeader())
        files.set('docid/page-bbb-222.rm', createRmHeader())

        const result = parseDocument(files, 'test-doc-id')

        expect(result).not.toBeNull()
        expect(result!.pages[0]!.pageId).toBe('page-bbb-222')
        expect(result!.pages[1]!.pageId).toBe('page-aaa-111')
    })

    /**
     * Issue #47, the shape of a real format 1 PDF: no cPages, a layer only on
     * the pages that were written on, and the mapping in redirectionPageMap.
     */
    test('gives a format 1 PDF layer its source page', () => {
        const content = JSON.stringify({
            ...JSON.parse(CONTENT_WITH_PAGES),
            fileType: 'pdf',
            formatVersion: 1,
            pageCount: 3,
            pages: ['page-aaa-111', 'page-bbb-222', 'page-ccc-333'],
            redirectionPageMap: [0, 1, 2]
        })

        const files = new Map<string, ArrayBuffer>()
        files.set('docid.metadata', toBuffer(METADATA))
        files.set('docid.content', toBuffer(content))
        files.set('docid.pdf', toBuffer('%PDF-1.4'))
        files.set('docid/page-bbb-222.rm', createRmHeader())

        const result = parseDocument(files, 'test-doc-id')

        expect(result!.sourceDocument?.kind).toBe('pdf')
        expect(result!.pages.length).toBe(1)
        expect(result!.pages[0]!.pageId).toBe('page-bbb-222')
        expect(result!.pages[0]!.sourcePageIndex).toBe(1)
    })

    test('counts the pages whose file cannot be read', () => {
        const older = createRmHeader()
        new Uint8Array(older).set(new TextEncoder().encode('reMarkable .lines file, version=5'))
        const files = new Map<string, ArrayBuffer>()
        files.set('docid.metadata', toBuffer(METADATA))
        files.set('docid.content', toBuffer(CONTENT_WITH_PAGES))
        files.set('docid/page-aaa-111.rm', createRmHeader())
        files.set('docid/page-bbb-222.rm', older)

        const result = parseDocument(files, 'test-doc-id')

        expect(result!.pages.map((page) => page.pageId)).toEqual(['page-aaa-111'])
        expect(result!.unreadablePages).toBe(1)
    })

    test.each(['pdf', 'epub'])('says that a %s document came without its original', (fileType) => {
        const content = JSON.stringify({ ...JSON.parse(CONTENT_WITH_PAGES), fileType })
        const files = new Map<string, ArrayBuffer>()
        files.set('docid.metadata', toBuffer(METADATA))
        files.set('docid.content', toBuffer(content))

        expect(parseDocument(files, 'test-doc-id')!.missingSource as string).toBe(fileType)

        files.set(`docid.${fileType}`, toBuffer('original'))
        const complete = parseDocument(files, 'test-doc-id')!
        expect(complete.missingSource).toBeUndefined()
        expect(complete.unreadablePages).toBeUndefined()
    })
})

describe('extractPageOrder', () => {
    test('returns null for null content', () => {
        expect(extractPageOrder(null)).toBeNull()
    })

    test('returns flat pages array when no cPages', () => {
        const content = JSON.parse(CONTENT_WITH_PAGES) as RemarkableDocumentContent
        const result = extractPageOrder(content)
        expect(result).toEqual(['page-aaa-111', 'page-bbb-222'])
    })

    test('prefers cPages sorted by idx.value', () => {
        const content = {
            ...JSON.parse(CONTENT_WITH_PAGES),
            cPages: {
                pages: [
                    { id: 'page-c', idx: { value: 'bc' } },
                    { id: 'page-a', idx: { value: 'ba' } },
                    { id: 'page-b', idx: { value: 'bb' } }
                ]
            }
        } as RemarkableDocumentContent

        const result = extractPageOrder(content)
        expect(result).toEqual(['page-a', 'page-b', 'page-c'])
    })

    test('falls back to pages when cPages is empty', () => {
        const content = {
            ...JSON.parse(CONTENT_WITH_PAGES),
            cPages: { pages: [] }
        } as RemarkableDocumentContent

        const result = extractPageOrder(content)
        expect(result).toEqual(['page-aaa-111', 'page-bbb-222'])
    })

    test('returns null when both pages and cPages are empty', () => {
        const content = {
            ...JSON.parse(CONTENT_WITH_PAGES),
            pages: [],
            cPages: { pages: [] }
        } as RemarkableDocumentContent

        const result = extractPageOrder(content)
        expect(result).toBeNull()
    })
})

describe('extractSourcePageMap', () => {
    const content = (pages: unknown[]): RemarkableDocumentContent =>
        ({ cPages: { pages } }) as unknown as RemarkableDocumentContent

    test('maps page ids to their source page index', () => {
        const map = extractSourcePageMap(
            content([
                { id: 'a', redir: { value: 0 } },
                { id: 'b', redir: { value: 1 } },
                { id: 'c', redir: { value: 2 } }
            ])
        )
        expect(map.get('a')).toBe(0)
        expect(map.get('b')).toBe(1)
        expect(map.get('c')).toBe(2)
    })

    /**
     * The case that matters: a device-inserted page has no redir. Defaulting it
     * to 0 would draw its ink onto the first page of the source document.
     */
    test('omits pages inserted on the device, rather than defaulting them to 0', () => {
        const map = extractSourcePageMap(
            content([
                { id: 'original', redir: { value: 0 } },
                { id: 'inserted' },
                { id: 'alsoInserted', redir: undefined }
            ])
        )
        expect(map.get('original')).toBe(0)
        expect(map.has('inserted')).toBe(false)
        expect(map.has('alsoInserted')).toBe(false)
        expect(map.size).toBe(1)
    })

    /**
     * Issue #47. A format 1 `.content` has no cPages; the mapping is the flat
     * `pages` array paired with `redirectionPageMap` by position. Reading only
     * cPages left every layer unmapped and no annotated copy was written.
     */
    test('maps a format 1 document through redirectionPageMap', () => {
        const map = extractSourcePageMap({
            pages: ['a', 'b', 'c'],
            redirectionPageMap: [0, 1, 2]
        })
        expect(map.get('a')).toBe(0)
        expect(map.get('b')).toBe(1)
        expect(map.get('c')).toBe(2)
    })

    test('a negative redirection is an inserted page with no source page', () => {
        const map = extractSourcePageMap({
            pages: ['original', 'inserted', 'later'],
            redirectionPageMap: [0, -1, 1]
        })
        expect(map.get('original')).toBe(0)
        expect(map.has('inserted')).toBe(false)
        expect(map.get('later')).toBe(1)
    })

    test('a page beyond the end of redirectionPageMap gets no source page', () => {
        const map = extractSourcePageMap({ pages: ['a', 'b'], redirectionPageMap: [0] })
        expect(map.get('a')).toBe(0)
        expect(map.has('b')).toBe(false)
    })

    /**
     * The identity case above passes with a naive `pages[i] -> i` mapping
     * too; this one does not, so it proves the map is actually read.
     */
    test('a redirection that is not the identity is followed', () => {
        const map = extractSourcePageMap({ pages: ['a', 'b'], redirectionPageMap: [3, 1] })
        expect(map.get('a')).toBe(3)
        expect(map.get('b')).toBe(1)
    })

    test('an older format 1 PDF without redirectionPageMap maps page i to source page i', () => {
        const map = extractSourcePageMap({ fileType: 'pdf', pages: ['a', 'b'] })
        expect(map.get('a')).toBe(0)
        expect(map.get('b')).toBe(1)
    })

    test('cPages wins over redirectionPageMap when both are present', () => {
        const map = extractSourcePageMap({
            pages: ['a'],
            redirectionPageMap: [5],
            cPages: { pages: [{ id: 'a', redir: { value: 0 } }] }
        })
        expect(map.get('a')).toBe(0)
    })

    test('a notebook has no mapping at all', () => {
        expect(extractSourcePageMap(content([{ id: 'a' }, { id: 'b' }])).size).toBe(0)
        expect(extractSourcePageMap({ pages: ['a', 'b'] }).size).toBe(0)
        expect(extractSourcePageMap({ fileType: 'notebook', pages: ['a', 'b'] }).size).toBe(0)
        expect(extractSourcePageMap(null).size).toBe(0)
    })
})

describe('extractSourceDocument', () => {
    const files = (entries: Record<string, ArrayBuffer>): Map<string, ArrayBuffer> =>
        new Map(Object.entries(entries))
    const content = (fileType: string): RemarkableDocumentContent =>
        ({ fileType }) as unknown as RemarkableDocumentContent

    test('finds the source PDF of a PDF-backed document', () => {
        const pdf = new ArrayBuffer(10)
        const source = extractSourceDocument(
            files({ 'doc.pdf': pdf, 'doc.content': new ArrayBuffer(1) }),
            content('pdf')
        )
        expect(source?.kind).toBe('pdf')
        expect(source?.data).toBe(pdf)
    })

    test('finds the source EPUB of an epub document', () => {
        const source = extractSourceDocument(
            files({ 'doc.epub': new ArrayBuffer(4) }),
            content('epub')
        )
        expect(source?.kind).toBe('epub')
    })

    test('a notebook has no source document', () => {
        expect(
            extractSourceDocument(files({ 'doc.pdf': new ArrayBuffer(4) }), content('notebook'))
        ).toBeUndefined()
        expect(extractSourceDocument(files({}), null)).toBeUndefined()
    })

    test('ignores anything nested under the page folder', () => {
        expect(
            extractSourceDocument(files({ 'doc/page.pdf': new ArrayBuffer(4) }), content('pdf'))
        ).toBeUndefined()
    })

    test('a claimed fileType with no blob returns undefined rather than throwing', () => {
        expect(
            extractSourceDocument(files({ 'doc.content': new ArrayBuffer(1) }), content('pdf'))
        ).toBeUndefined()
    })
})

describe('extractPageAssets', () => {
    const ASSET = new ArrayBuffer(4)

    test('groups assets by the page folder that holds them', () => {
        const files = new Map<string, ArrayBuffer>([
            ['doc-id/page-a.rm', new ArrayBuffer(1)],
            ['doc-id/page-a/first.png', ASSET],
            ['doc-id/page-a/second.png', ASSET],
            ['doc-id/page-b/other.png', ASSET]
        ])

        const assets = extractPageAssets(files)

        expect([...assets.get('page-a')!.keys()].sort()).toEqual(['first.png', 'second.png'])
        expect(assets.get('page-b')!.get('other.png')).toBe(ASSET)
    })

    test('collects an asset whatever its extension', () => {
        // The .rm file decides which assets exist, not an extension table here.
        // Gating on a list of known extensions meant an unlisted format
        // resolved to no data, which made a capture-only page look blank and
        // deleted it from the output — the original issue #36 symptom.
        const files = new Map<string, ArrayBuffer>([
            ['doc-id/page-a/a.png', ASSET],
            ['doc-id/page-a/b.jpg', ASSET],
            ['doc-id/page-a/c.webp', ASSET],
            ['doc-id/page-a/d.heic', ASSET],
            ['doc-id/page-a/e.tiff', ASSET],
            ['doc-id/page-a/no-extension', ASSET]
        ])

        expect([...extractPageAssets(files).get('page-a')!.keys()].sort()).toEqual([
            'a.png',
            'b.jpg',
            'c.webp',
            'd.heic',
            'e.tiff',
            'no-extension'
        ])
    })

    test('keeps document files out of any real page bucket', () => {
        // .content and .metadata sit at the archive root, and a page's .rm file
        // is grouped under the document id, which is never a page id. All land
        // in keys nothing reads.
        const files = new Map<string, ArrayBuffer>([
            ['doc-id.content', new ArrayBuffer(1)],
            ['doc-id.metadata', new ArrayBuffer(1)],
            ['doc-id/page-a.rm', new ArrayBuffer(1)],
            ['doc-id/page-a/capture.png', ASSET]
        ])

        const assets = extractPageAssets(files)

        expect([...assets.get('page-a')!.keys()]).toEqual(['capture.png'])
        expect(assets.has('doc-id.content')).toBe(false)
        expect(assets.get('doc-id')!.has('page-a.rm')).toBe(true)
    })

    test('skips a file with no page folder to attribute it to', () => {
        expect(extractPageAssets(new Map([['loose.png', ASSET]])).size).toBe(0)
    })
})

describe('page templates', () => {
    const parse = (
        content: Record<string, unknown>,
        extra: Record<string, ArrayBuffer> = {}
    ): ReturnType<typeof parseDocument> =>
        parseDocument(
            new Map(
                Object.entries({
                    'd.metadata': toBuffer(METADATA),
                    'd.content': toBuffer(JSON.stringify(content)),
                    'd/a.rm': createRmHeader(),
                    'd/b.rm': createRmHeader(),
                    ...extra
                })
            ),
            'd'
        )
    const lined = (id: string, idx: string): Record<string, unknown> => ({
        id,
        idx: { value: idx },
        template: { timestamp: '1:1', value: 'P Lines medium' }
    })

    test('a page gets its own template, whatever the order of the pages', () => {
        const pages = [{ ...lined('a', 'bb') }, { id: 'b', idx: { value: 'ba' } }]
        const result = parse({ fileType: 'notebook', orientation: 'landscape', cPages: { pages } })
        expect(result?.pages.map((page) => [page.pageId, page.template])).toEqual([
            ['b', undefined],
            ['a', { name: 'P Lines medium', page: { width: 1872, height: 1404 } }]
        ])
    })

    test('format 1 takes it from .pagedata', () => {
        const result = parse(
            { fileType: 'notebook', pages: ['a', 'b'] },
            { 'd.pagedata': toBuffer('Blank\nP Grid small\n') }
        )
        expect(result?.pages.map((page) => page.template?.name)).toEqual([
            undefined,
            'P Grid small'
        ])
    })

    test('a page of an imported PDF has the PDF; only an inserted page has a template', () => {
        const pages = [{ ...lined('a', 'ba'), redir: { value: 0 } }, lined('b', 'bb')]
        const result = parse({ fileType: 'pdf', cPages: { pages } }, { 'd.pdf': toBuffer('%PDF') })
        expect(result?.pages.map((page) => page.template?.name)).toEqual([
            undefined,
            'P Lines medium'
        ])
    })

    test('a background that is hidden on the device stays hidden', () => {
        const info = Uint8Array.fromHex('1c060000001f00002f00002c050000001f00002100')
        const block = new Uint8Array([info.length, 0, 0, 0, 0, 0, 1, 0x0d, ...info])
        const file = new Uint8Array(RM_HEADER_LENGTH + block.length)
        file.set(new Uint8Array(createRmHeader()))
        file.set(block, RM_HEADER_LENGTH)
        const result = parse(
            { fileType: 'notebook', cPages: { pages: [lined('a', 'ba'), lined('b', 'bb')] } },
            { 'd/a.rm': file.buffer }
        )
        expect(result?.pages.map((page) => page.template?.name)).toEqual([
            undefined,
            'P Lines medium'
        ])
    })
})
