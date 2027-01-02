import { beforeEach, describe, expect, mock, test } from 'bun:test'
import { file } from 'bun'
import * as obsidian from 'obsidian'
import type { Vault } from 'obsidian'
import { renderAndWritePages, resolvePdfImageFormat } from './document-output.service'
import type { DocumentOutputDeps, RenderAndWriteOptions } from './document-output.service'
import type { PageBackground } from '../template/template-painter'
import type { DocumentTemplates, TemplateProblem } from '../template/template.service'
import type { PdfPageImage } from './pdf-writer.service'
import type { Page, SourceDocument } from '../../domain/notebook'
import { END_MARKER } from '../../domain/text'
import { DEFAULT_SETTINGS } from '../../types/plugin-settings.intf'
import type { PluginSettings } from '../../types/plugin-settings.intf'
import { buildDocumentPath } from './markdown-writer.service'
import type { AnnotateFailureReason } from './pdf-annotator.service'

const notices: string[] = []

void mock.module('obsidian', () => ({
    ...obsidian,
    Notice: class {
        constructor(message: string) {
            notices.push(message)
        }
    }
}))

beforeEach(() => {
    notices.length = 0
})

const page = (pageIndex: number): Page => ({
    pageId: `p${pageIndex}`,
    pageIndex,
    strokes: []
})

interface Harness {
    deps: DocumentOutputDeps
    renderCalls: { pageIndex: number; format: string }[]
    /** The background each render call got */
    backgrounds: (PageBackground | null | undefined)[]
    imageWrites: { pageIndex: number; format: string }[]
    pdfWrites: { name: string }[]
    fileWrites: { name: string; extension: string }[]
    pdfPages: PdfPageImage[][]
    annotateCalls: { bytes: number; layers: number }[]
    notesWritten: { name: string; contents: string }[]
}

function createHarness(
    options: {
        failingPages?: number[]
        pdfBuildFails?: boolean
        annotateFails?: AnnotateFailureReason
    } = {}
): Harness {
    const renderCalls: Harness['renderCalls'] = []
    const backgrounds: Harness['backgrounds'] = []
    const imageWrites: Harness['imageWrites'] = []
    const pdfWrites: Harness['pdfWrites'] = []
    const fileWrites: Harness['fileWrites'] = []
    const pdfPages: PdfPageImage[][] = []
    const annotateCalls: Harness['annotateCalls'] = []
    const notesWritten: Harness['notesWritten'] = []

    const deps: DocumentOutputDeps = {
        renderPage: (p, format, _quality, template): Promise<ArrayBuffer | null> => {
            renderCalls.push({ pageIndex: p.pageIndex, format: format ?? 'jpeg' })
            backgrounds.push(template)
            if (options.failingPages?.includes(p.pageIndex)) return Promise.resolve(null)
            return Promise.resolve(new ArrayBuffer(4))
        },
        writePageImage: (_vault, _target, _folder, _name, pageIndex, _data, format) => {
            imageWrites.push({ pageIndex, format })
            return Promise.resolve('path')
        },
        buildPdf: (pages): Promise<ArrayBuffer | null> => {
            pdfPages.push([...pages])
            return Promise.resolve(options.pdfBuildFails ? null : new ArrayBuffer(16))
        },
        writeDocumentPdf: (_vault, _target, _folder, name): Promise<string> => {
            pdfWrites.push({ name })
            return Promise.resolve(`${name}.pdf`)
        },
        writeDocumentFile: (_vault, _target, _folder, name, _data, extension): Promise<string> => {
            fileWrites.push({ name, extension })
            return Promise.resolve(`${name}.${extension}`)
        },
        writeMarkdownNote: (_vault, _target, _folder, name, contents): Promise<string> => {
            notesWritten.push({ name, contents })
            return Promise.resolve(`${name}.md`)
        },
        annotateSourcePdf: (data, pages) => {
            annotateCalls.push({ bytes: data.byteLength, layers: pages.length })
            if (options.annotateFails) return Promise.resolve({ failure: options.annotateFails })
            const annotatable = pages.filter((p) => p.sourcePageIndex !== undefined)
            return Promise.resolve({
                data: new ArrayBuffer(32),
                annotatedPages: annotatable.length,
                skippedPages: pages.length - annotatable.length,
                highlights: pages.reduce((n, p) => n + (p.highlights?.length ?? 0), 0)
            })
        }
    }

    return {
        deps,
        renderCalls,
        backgrounds,
        imageWrites,
        pdfWrites,
        fileWrites,
        pdfPages,
        annotateCalls,
        notesWritten
    }
}

async function run(
    harness: Harness,
    settings: Partial<PluginSettings>,
    pages: Page[] = [page(0), page(1)],
    extra: Partial<RenderAndWriteOptions> = {}
): Promise<Awaited<ReturnType<typeof renderAndWritePages>>> {
    return renderAndWritePages(
        {
            pages,
            notebookName: 'Notebook',
            folderPath: 'Work',
            settings: { ...DEFAULT_SETTINGS, ...settings },
            vault: {} as Vault,
            onPageProgress: () => {},
            ...extra
        },
        harness.deps
    )
}

describe('resolvePdfImageFormat', () => {
    test('JPEG and PNG embed as themselves', () => {
        expect(resolvePdfImageFormat('jpeg')).toBe('jpeg')
        expect(resolvePdfImageFormat('png')).toBe('png')
    })

    test('WebP falls back to JPEG, since a PDF has no WebP filter', () => {
        expect(resolvePdfImageFormat('webp')).toBe('jpeg')
    })
})

describe('renderAndWritePages toggle combinations', () => {
    test('images only: writes images, builds no PDF', async () => {
        const h = createHarness()
        const result = await run(h, { saveImages: true, savePdf: false })

        expect(h.imageWrites).toHaveLength(2)
        expect(h.pdfWrites).toHaveLength(0)
        expect(result.pdfWritten).toBe(false)
        expect(result.totalPages).toBe(2)
    })

    test('PDF only: writes one PDF, no loose images', async () => {
        const h = createHarness()
        const result = await run(h, { saveImages: false, savePdf: true })

        expect(h.imageWrites).toHaveLength(0)
        expect(h.pdfWrites).toEqual([{ name: 'Notebook' }])
        expect(result.pdfWritten).toBe(true)
    })

    test('both: writes images and one PDF', async () => {
        const h = createHarness()
        await run(h, { saveImages: true, savePdf: true })

        expect(h.imageWrites).toHaveLength(2)
        expect(h.pdfWrites).toEqual([{ name: 'Notebook' }])
    })

    test('neither: writes nothing but still renders, so failures stay counted', async () => {
        const h = createHarness()
        const result = await run(h, { saveImages: false, savePdf: false })

        expect(h.imageWrites).toHaveLength(0)
        expect(h.pdfWrites).toHaveLength(0)
        expect(h.renderCalls).toHaveLength(2)
        expect(result.totalPages).toBe(2)
    })
})

describe('renderAndWritePages encoding', () => {
    test('renders each page once when both outputs share an encoding', async () => {
        const h = createHarness()
        await run(h, { saveImages: true, savePdf: true, imageFormat: 'jpeg' })

        expect(h.renderCalls).toHaveLength(2)
        expect(h.renderCalls.every((c) => c.format === 'jpeg')).toBe(true)
    })

    test('WebP with PDF renders twice: WebP for the file, JPEG for the PDF', async () => {
        const h = createHarness()
        await run(h, { saveImages: true, savePdf: true, imageFormat: 'webp' })

        expect(h.renderCalls).toHaveLength(4)
        expect(h.renderCalls.filter((c) => c.format === 'webp')).toHaveLength(2)
        expect(h.renderCalls.filter((c) => c.format === 'jpeg')).toHaveLength(2)
        expect(h.imageWrites.every((w) => w.format === 'webp')).toBe(true)
        expect(h.pdfPages[0]!.every((p) => p.format === 'jpeg')).toBe(true)
    })

    test('WebP without loose images renders JPEG once per page', async () => {
        const h = createHarness()
        await run(h, { saveImages: false, savePdf: true, imageFormat: 'webp' })

        expect(h.renderCalls).toHaveLength(2)
        expect(h.renderCalls.every((c) => c.format === 'jpeg')).toBe(true)
    })

    test('PNG embeds as PNG', async () => {
        const h = createHarness()
        await run(h, { saveImages: false, savePdf: true, imageFormat: 'png' })

        expect(h.pdfPages[0]!.every((p) => p.format === 'png')).toBe(true)
    })
})

describe('renderAndWritePages failures', () => {
    test('a failed page is counted and excluded from both outputs', async () => {
        const h = createHarness({ failingPages: [1] })
        const result = await run(h, { saveImages: true, savePdf: true }, [
            page(0),
            page(1),
            page(2)
        ])

        expect(result.totalPages).toBe(3)
        expect(result.failedPages).toBe(1)
        expect(h.imageWrites.map((w) => w.pageIndex)).toEqual([0, 2])
        expect(h.pdfPages[0]).toHaveLength(2)
    })

    test('every page failing writes no PDF at all', async () => {
        const h = createHarness({ failingPages: [0, 1] })
        const result = await run(h, { saveImages: false, savePdf: true })

        expect(result.failedPages).toBe(2)
        expect(h.pdfWrites).toHaveLength(0)
        expect(result.pdfWritten).toBe(false)
    })

    test('a PDF that cannot be built is reported, not written', async () => {
        const h = createHarness({ pdfBuildFails: true })
        const result = await run(h, { saveImages: true, savePdf: true })

        expect(h.imageWrites).toHaveLength(2)
        expect(h.pdfWrites).toHaveLength(0)
        expect(result.pdfWritten).toBe(false)
    })
})

describe('renderAndWritePages progress', () => {
    test('reports each page in order with the running failure count', async () => {
        const h = createHarness({ failingPages: [0] })
        const seen: number[][] = []

        await renderAndWritePages(
            {
                pages: [page(0), page(1), page(2)],
                notebookName: 'Notebook',
                folderPath: '',
                settings: { ...DEFAULT_SETTINGS },
                vault: {} as Vault,
                onPageProgress: (current, total, failed) => seen.push([current, total, failed])
            },
            h.deps
        )

        expect(seen).toEqual([
            [1, 3, 0],
            [2, 3, 1],
            [3, 3, 1]
        ])
    })
})

const sourcePdf = (): SourceDocument => ({ kind: 'pdf', data: new ArrayBuffer(2048) })

const sourcePage = (pageIndex: number, sourcePageIndex?: number): Page => ({
    pageId: `sp${pageIndex}`,
    pageIndex,
    strokes: [],
    ...(sourcePageIndex === undefined ? {} : { sourcePageIndex })
})

async function runSourceBacked(
    h: Harness,
    settings: Partial<PluginSettings>,
    pages: Page[],
    source: SourceDocument | null = sourcePdf(),
    notebookName = 'Book'
): Promise<Awaited<ReturnType<typeof renderAndWritePages>>> {
    return renderAndWritePages(
        {
            pages,
            notebookName,
            folderPath: 'Work',
            settings: { ...DEFAULT_SETTINGS, ...settings },
            vault: {} as Vault,
            onPageProgress: () => {},
            ...(source ? { sourceDocument: source } : {})
        },
        h.deps
    )
}

describe('source-backed documents', () => {
    test('writes the source through and an annotated copy beside it', async () => {
        const h = createHarness()
        const result = await runSourceBacked(h, { savePdf: true, saveImages: false }, [
            sourcePage(0, 0)
        ])

        expect(h.fileWrites).toEqual([{ name: 'Book', extension: 'pdf' }])
        expect(h.pdfWrites.map((w) => w.name)).toEqual(['Book (annotated)'])
        expect(result.sourceWritten).toBe(true)
        expect(result.annotatedWritten).toBe(true)
        expect(result.annotationsUnplaced).toBe(false)
    })

    /**
     * The bug this whole phase exists to fix: assembling page images into a PDF
     * would discard the original document and leave ink on blank pages.
     */
    test('never assembles page images into a PDF when a source exists', async () => {
        const h = createHarness()
        await runSourceBacked(h, { savePdf: true, saveImages: false }, [sourcePage(0, 0)])

        expect(h.pdfPages).toHaveLength(0)
        expect(h.annotateCalls).toHaveLength(1)
    })

    /**
     * ADR 0003 (#55). With `savePdf` off the only output used to be page
     * images, which carry the ink and never the source text: a fresh install
     * synced "ghost annotations". The source is the document, so it and its
     * annotated copy are written whatever `savePdf` says.
     */
    test('writes the source and the annotated copy even when savePdf is off', async () => {
        const h = createHarness()
        const result = await runSourceBacked(h, { savePdf: false, saveImages: true }, [
            sourcePage(0, 0)
        ])

        expect(h.fileWrites).toEqual([{ name: 'Book', extension: 'pdf' }])
        expect(h.pdfWrites.map((w) => w.name)).toEqual(['Book (annotated)'])
        expect(h.pdfPages).toHaveLength(0)
        expect(h.imageWrites).toHaveLength(1)
        expect(result.sourceWritten).toBe(true)
        expect(result.annotatedWritten).toBe(true)
    })

    test('with savePdf and images off, the source and annotated copy are the output', async () => {
        const h = createHarness()
        const result = await runSourceBacked(h, { savePdf: false, saveImages: false }, [
            sourcePage(0, 0)
        ])

        expect(h.fileWrites).toEqual([{ name: 'Book', extension: 'pdf' }])
        expect(h.pdfWrites.map((w) => w.name)).toEqual(['Book (annotated)'])
        expect(h.imageWrites).toHaveLength(0)
        expect(result.sourceWritten).toBe(true)
    })

    test('still writes the source when no layer maps to a source page', async () => {
        const h = createHarness()
        // Every layer sits on a device-inserted page
        const result = await runSourceBacked(h, { savePdf: true, saveImages: false }, [
            sourcePage(0),
            sourcePage(1)
        ])

        expect(h.fileWrites).toEqual([{ name: 'Book', extension: 'pdf' }])
        expect(h.pdfWrites).toHaveLength(0)
        expect(result.sourceWritten).toBe(true)
        expect(result.annotatedWritten).toBe(false)
        // Issue #47: ink that lands nowhere is reported, not left looking
        // like a clean sync of an untouched original.
        expect(result.annotationsUnplaced).toBe(true)
    })

    test('a failed annotation still leaves the source in the vault', async () => {
        const h = createHarness({ annotateFails: 'unreadable' })
        const result = await runSourceBacked(h, { savePdf: true, saveImages: false }, [
            sourcePage(0, 0)
        ])

        expect(h.fileWrites).toEqual([{ name: 'Book', extension: 'pdf' }])
        expect(h.pdfWrites).toHaveLength(0)
        expect(result.sourceWritten).toBe(true)
        expect(result.annotatedWritten).toBe(false)
        // Its own Notice already covers it
        expect(result.annotationsUnplaced).toBe(false)
    })

    test('an EPUB source is written through but never annotated', async () => {
        const h = createHarness()
        const result = await runSourceBacked(
            h,
            { savePdf: true, saveImages: false },
            [sourcePage(0, 0)],
            { kind: 'epub', data: new ArrayBuffer(64) }
        )

        // Regression: the EPUB bytes were previously written under a `.pdf`
        // name, producing a file no reader could open.
        expect(h.fileWrites).toEqual([{ name: 'Book', extension: 'epub' }])
        expect(h.pdfWrites).toHaveLength(0)
        expect(h.annotateCalls).toHaveLength(0)
        expect(result.annotatedWritten).toBe(false)
    })

    /**
     * Regression: the pipeline used to bail out with "No pages with content
     * found" before the output stage, so an imported PDF the user never drew
     * on was never written at all.
     */
    test('a source with no annotated pages still writes the source through', async () => {
        const h = createHarness()
        const result = await runSourceBacked(h, { savePdf: true, saveImages: false }, [])

        expect(h.fileWrites).toEqual([{ name: 'Book', extension: 'pdf' }])
        expect(result.sourceWritten).toBe(true)
        expect(result.annotatedWritten).toBe(false)
        // Nothing was drawn, so nothing went missing
        expect(result.annotationsUnplaced).toBe(false)
    })

    test('a source-backed document never renders pages it will not write', async () => {
        const h = createHarness()
        // savePdf on, images off: the pages feed no raster output at all
        await runSourceBacked(h, { savePdf: true, saveImages: false }, [
            sourcePage(0, 0),
            sourcePage(1, 1)
        ])

        expect(h.renderCalls).toHaveLength(0)
        expect(h.pdfPages).toHaveLength(0)
    })

    test('a notebook is unaffected and still assembles its images', async () => {
        const h = createHarness()
        const result = await runSourceBacked(
            h,
            { savePdf: true, saveImages: false },
            [page(0), page(1)],
            null
        )

        expect(h.pdfPages).toHaveLength(1)
        expect(result.pdfWritten).toBe(true)
        expect(result.sourceWritten).toBe(false)
    })
})

const highlightedPage = (pageIndex: number, sourcePageIndex = 0): Page => ({
    pageId: `hp${pageIndex}`,
    pageIndex,
    strokes: [],
    sourcePageIndex,
    highlights: [{ text: 'Some highlighted words', color: 9, rects: [] }]
})

/**
 * A notice reaches only somebody who looks at Obsidian. A caller that cannot
 * see it (the command line) needs the same words in the result.
 */
describe('an expected PDF that was not written', () => {
    test('a notebook whose PDF cannot be built', async () => {
        const h = createHarness({ pdfBuildFails: true })
        const { warnings, pdfFailed } = await run(h, { saveImages: false, savePdf: true })

        expect(pdfFailed).toBe(true)
        expect(warnings).toEqual(['failed to build the PDF'])
        expect(notices).toEqual(['Notebook: failed to build the PDF'])
    })

    test('a source PDF whose ink matches no page', async () => {
        const { warnings } = await runSourceBacked(createHarness(), {}, [sourcePage(0)])

        const reason =
            'no annotated page could be matched to the source PDF; only the original was saved'
        expect(warnings).toEqual([reason])
        expect(notices).toEqual([`Book: ${reason}`])
    })

    test.each([
        [
            'needs-password',
            'the source PDF needs a password to open, so it could not be annotated; the original was still saved'
        ],
        [
            'too-large',
            'the source PDF is too large to annotate (over 80 MB); the original was still saved'
        ],
        [
            'unreadable',
            'the source PDF could not be read, so it could not be annotated; the original was still saved'
        ],
        ['save-failed', 'the annotated PDF could not be written; the original was still saved']
    ] as const)('a source PDF that cannot be annotated: %p', async (annotateFails, reason) => {
        const h = createHarness({ annotateFails })
        const { warnings } = await runSourceBacked(h, {}, [sourcePage(0, 0)])

        expect(warnings).toEqual([reason])
        expect(notices).toEqual([`Book: ${reason}`])
    })

    test('ink that the annotated copy does not have, without a notice', async () => {
        const { warnings } = await runSourceBacked(createHarness(), {}, [
            sourcePage(0, 0),
            sourcePage(1)
        ])

        expect(warnings).toEqual([
            '1 of 2 pages with ink match no page of the source PDF, so the annotated copy does not have them'
        ])
        expect(notices).toEqual([])
    })

    test('nothing to say when every expected file was written', async () => {
        const notebook = await run(createHarness(), { savePdf: true })
        const source = await runSourceBacked(createHarness(), {}, [sourcePage(0, 0)])
        const untouched = await runSourceBacked(createHarness(), {}, [])

        expect([notebook.warnings, source.warnings, untouched.warnings]).toEqual([[], [], []])
        expect(notices).toEqual([])
    })
})

const typedPage = (pageIndex: number): Page => ({
    ...page(pageIndex),
    text: {
        items: [
            {
                itemId: { author: 1, counter: 16 },
                leftId: END_MARKER,
                rightId: END_MARKER,
                deletedLength: 0,
                text: 'Typed'
            }
        ],
        styles: [],
        x: 0,
        y: 0,
        width: 100
    }
})

/** The number of failed pages alone does not say whether the vault holds anything. */
describe('what was written', () => {
    test.each([
        ['a page image', { saveImages: true }],
        ['a PDF', { saveImages: false, savePdf: true }],
        ['a typed text note', { saveImages: false, savePdf: false, saveTypedTextNote: true }]
    ])('a notebook: %s', async (_what, settings) => {
        const { wroteFiles } = await run(createHarness(), settings, [typedPage(0)])
        expect(wroteFiles).toBe(true)
    })

    test('nothing: no page rendered, or no output enabled', async () => {
        const failed = await run(createHarness({ failingPages: [0, 1] }), { savePdf: true })
        const off = await run(createHarness(), { saveImages: false, savePdf: false })
        expect([failed.wroteFiles, off.wroteFiles]).toEqual([false, false])
        expect(failed.warnings).toEqual([])
    })

    test('no page rendered: names the files that were written, without a notice', async () => {
        const failing = { failingPages: [0] }
        const epub: SourceDocument = { kind: 'epub', data: new ArrayBuffer(8) }
        const results = [
            await runSourceBacked(createHarness(failing), {}, [sourcePage(0, 0)]),
            await runSourceBacked(createHarness(failing), {}, [sourcePage(0)], epub),
            await runSourceBacked(createHarness(failing), { saveHighlightsNote: true }, [
                highlightedPage(0)
            ]),
            await run(createHarness(failing), { saveTypedTextNote: true }, [typedPage(0)])
        ]

        const reason = 'no page could be rendered, so only this was written:'
        expect(results.map(({ wroteFiles }) => wroteFiles)).toEqual([true, true, true, true])
        expect(results.map(({ warnings }) => warnings)).toEqual([
            [`${reason} the original, the annotated copy`],
            [`${reason} the original`],
            [`${reason} the original, the annotated copy, the highlights note`],
            [`${reason} the typed text note`]
        ])
        expect(notices).toEqual([])
    })

    test('some pages rendered: the count of failed pages says it all', async () => {
        const { warnings, wroteFiles } = await runSourceBacked(
            createHarness({ failingPages: [0] }),
            {},
            [sourcePage(0, 0), sourcePage(1, 1)]
        )
        expect(wroteFiles).toBe(true)
        expect(warnings).toEqual([])
    })
})

/** Not a mistake of the sync, but a caller that sees only the answer cannot know it. */
describe('pages that no enabled output shows', () => {
    const off = { saveImages: false, savePdf: false }
    const epub: SourceDocument = { kind: 'epub', data: new ArrayBuffer(8) }

    test('a notebook with images and PDF off names both settings, without a notice', async () => {
        const three = await run(createHarness(), off, [page(0), page(1), page(2)])
        const one = await run(createHarness(), off, [page(0)])

        const because = 'is in no file, because "Save images" and "Save as PDF" are off'
        expect(three.warnings).toEqual([`what was written on 3 pages ${because}`])
        expect(one.warnings).toEqual([`what was written on 1 page ${because}`])
        expect(notices).toEqual([])
    })

    test('an EPUB names only the setting that helps', async () => {
        for (const savePdf of [true, false]) {
            const { warnings } = await runSourceBacked(
                createHarness(),
                { saveImages: false, savePdf },
                [sourcePage(0)],
                epub
            )
            expect(warnings).toEqual([
                'what was written on 1 page is in no file, because "Save images" is off'
            ])
        }
        expect(notices).toEqual([])
    })

    test('the names are those of the settings tab', async () => {
        const { warnings } = await run(createHarness(), off)
        const tab = await file(`${import.meta.dir}/../../settings/settings-tab.ts`).text()
        const names = [...warnings.join().matchAll(/"([^"]+)"/g)].map((match) => match[1])
        expect(names).toHaveLength(2)
        for (const name of names) {
            expect(tab).toContain(`name: '${name}'`)
        }
    })

    test('a page in a note is in a file', async () => {
        const notes = { ...off, saveTypedTextNote: true, saveHighlightsNote: true }
        const all = await run(createHarness(), notes, [typedPage(0), highlightedPage(1)])
        expect(all.warnings).toEqual([])

        const some = await run(createHarness(), notes, [typedPage(0), page(1), highlightedPage(2)])
        expect(some.warnings).toHaveLength(1)
        expect(some.warnings[0]).toStartWith('what was written on 1 page is in no file')

        const noNotes = await run(createHarness(), off, [typedPage(0), highlightedPage(1)])
        expect(noNotes.warnings[0]).toStartWith('what was written on 2 pages is in no file')
    })

    test('a page that failed to render is counted once, as failed', async () => {
        const some = await run(createHarness({ failingPages: [0] }), off)
        expect(some.failedPages).toBe(1)
        expect(some.warnings[0]).toStartWith('what was written on 1 page is in no file')

        const none = await run(createHarness({ failingPages: [0, 1] }), off)
        expect(none.warnings).toEqual([])
    })

    test('nothing to say with one output on, for a PDF, or without a page', async () => {
        const results = [
            await run(createHarness(), { saveImages: true, savePdf: false }),
            await run(createHarness(), { saveImages: false, savePdf: true }),
            await runSourceBacked(createHarness(), off, [sourcePage(0, 0)]),
            await runSourceBacked(createHarness(), { saveImages: true }, [sourcePage(0)], epub),
            await runSourceBacked(createHarness(), off, [], epub),
            await runSourceBacked(createHarness(), off, [])
        ]
        expect(results.flatMap(({ warnings }) => warnings)).toEqual([])
    })

    test('a PDF without its annotated copy has its own words already', async () => {
        const { warnings } = await runSourceBacked(
            createHarness({ annotateFails: 'too-large' }),
            off,
            [sourcePage(0, 0)]
        )
        expect(warnings).toHaveLength(1)
        expect(warnings[0]).toStartWith('the source PDF is too large to annotate')
    })
})

describe('highlights note toggle', () => {
    test('off by default: no note is written even when highlights exist', async () => {
        const h = createHarness()
        const result = await runSourceBacked(h, { savePdf: true, saveImages: false }, [
            highlightedPage(0)
        ])

        expect(h.notesWritten).toHaveLength(0)
        expect(result.highlightsNoteWritten).toBe(false)
    })

    test('on: writes one note named after the document', async () => {
        const h = createHarness()
        const result = await runSourceBacked(
            h,
            { savePdf: true, saveImages: false, saveHighlightsNote: true },
            [highlightedPage(0)]
        )

        expect(h.notesWritten.map((n) => n.name)).toEqual(['Book (highlights)'])
        expect(h.notesWritten[0]!.contents).toContain('Some highlighted words')
        expect(result.highlightsNoteWritten).toBe(true)
    })

    test('on but no highlights: still no note, so vaults stay quiet', async () => {
        const h = createHarness()
        const result = await runSourceBacked(
            h,
            { savePdf: true, saveImages: false, saveHighlightsNote: true },
            [sourcePage(0, 0)]
        )

        expect(h.notesWritten).toHaveLength(0)
        expect(result.highlightsNoteWritten).toBe(false)
    })

    /**
     * The toggle governs the markdown only. Highlights are embedded in the
     * annotated PDF either way, since that is part of reproducing the document
     * faithfully rather than an extra output.
     */
    test('the annotated PDF is written regardless of the toggle', async () => {
        for (const saveHighlightsNote of [true, false]) {
            const h = createHarness()
            const result = await runSourceBacked(
                h,
                { savePdf: true, saveImages: false, saveHighlightsNote },
                [highlightedPage(0)]
            )
            expect(result.annotatedWritten).toBe(true)
            expect(h.annotateCalls).toHaveLength(1)
        }
    })

    test('the note does not depend on savePdf', async () => {
        const h = createHarness()
        const result = await runSourceBacked(
            h,
            { savePdf: false, saveImages: false, saveHighlightsNote: true },
            [highlightedPage(0)]
        )

        expect(result.highlightsNoteWritten).toBe(true)
        // The annotated copy it links to is written whatever savePdf says (ADR 0003)
        expect(result.annotatedWritten).toBe(true)
    })
})

describe('highlights note link to the annotated PDF', () => {
    // Expected values are literals, not recomputed with the helpers under
    // test: the link must name the file the real path builder writes.
    test.each([
        ['Book', '[[Book (annotated).pdf]]'],
        ['Notes [v2]', '[Notes \\[v2\\] (annotated).pdf](<Notes [v2] (annotated).pdf>)'],
        ['A|B', '[A\\|B (annotated).pdf](<A|B (annotated).pdf>)'],
        ['C# notes', '`C# notes (annotated).pdf`']
    ])('links %p as %p, the file the writer produced', async (notebookName, expectedLink) => {
        const h = createHarness()
        await runSourceBacked(
            h,
            { savePdf: true, saveImages: false, saveHighlightsNote: true },
            [highlightedPage(0)],
            sourcePdf(),
            notebookName
        )

        const writtenAs = h.pdfWrites[0]!.name
        expect(buildDocumentPath('rM', 'Work', writtenAs, 'pdf')).toBe(
            `rM/Work/${notebookName} (annotated).pdf`
        )
        expect(h.notesWritten[0]!.contents).toContain(`Annotated document: ${expectedLink}`)
    })
})

describe('page backgrounds', () => {
    const loaded = { template: { name: 'Lines' } } as PageBackground
    const lined = (pageIndex: number): Page => ({
        ...page(pageIndex),
        template: { name: 'Lines', page: { width: 1404, height: 1872 } }
    })

    function fakeTemplates(problems: TemplateProblem[] = []): {
        templates: DocumentTemplates
        loads: string[]
        disposed: () => number
    } {
        const loads: string[] = []
        let disposed = 0
        return {
            loads,
            disposed: () => disposed,
            templates: {
                load: ({ name }): Promise<PageBackground | null> => {
                    loads.push(name)
                    return Promise.resolve(problems.length > 0 ? null : loaded)
                },
                problems: () => problems,
                dispose: () => void disposed++
            }
        }
    }

    test('go to the loose image and to the PDF, for the pages that have one', async () => {
        const harness = createHarness()
        const { templates, disposed } = fakeTemplates()
        await run(
            harness,
            { saveImages: true, savePdf: true, imageFormat: 'webp' },
            [lined(0), page(1)],
            { templates }
        )
        expect(harness.renderCalls.map((call) => call.pageIndex)).toEqual([0, 0, 1, 1])
        expect(harness.backgrounds).toEqual([loaded, loaded, null, null])
        expect(disposed()).toBe(1)
    })

    test('are not fetched when no page is drawn', async () => {
        const { templates, loads } = fakeTemplates()
        await run(
            createHarness(),
            { saveImages: false, savePdf: false, saveTypedTextNote: true },
            [lined(0)],
            { templates }
        )
        expect(loads).toEqual([])
    })

    test('one that is missing does not fail the page; the notice comes once', async () => {
        const settings = { saveImages: true, savePdf: false }
        const first = await run(createHarness(), settings, [lined(0)], {
            templates: fakeTemplates([{ message: 'no Lines', isNew: true }]).templates
        })
        const second = await run(createHarness(), settings, [lined(0)], {
            templates: fakeTemplates([{ message: 'no Lines', isNew: false }]).templates
        })
        expect([first.failedPages, second.failedPages]).toEqual([0, 0])
        expect(first.warnings).toEqual(['no Lines'])
        expect(second.warnings).toEqual(['no Lines'])
        expect(notices).toEqual(['Notebook: no Lines'])
    })

    test('are released when a write fails', async () => {
        const harness = createHarness()
        harness.deps.writePageImage = (): Promise<string> => Promise.reject(new Error('disk full'))
        const { templates, disposed } = fakeTemplates()
        const failed = await run(harness, { saveImages: true }, [lined(0)], { templates }).catch(
            (error: unknown) => error
        )
        expect(failed).toBeInstanceOf(Error)
        expect(disposed()).toBe(1)
    })
})
