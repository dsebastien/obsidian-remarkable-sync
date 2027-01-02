import { test, expect, describe } from 'bun:test'
import { createNotebookPipelineService } from './notebook-pipeline.service'
import type { PipelineDeps, PipelineProgress } from './notebook-pipeline.service'
import type { RemarkableSyncPlugin } from '../../plugin'
import { DEFAULT_SETTINGS } from '../../types/plugin-settings.intf'
import type { Notebook, NotebookSummary, Page } from '../../domain/notebook'
import { PenType, StrokeColor } from '../../domain/notebook'

function contentPage(pageIndex: number): Page {
    return {
        pageId: `page-${pageIndex}`,
        pageIndex,
        strokes: [
            {
                penType: PenType.FinelinerV2,
                color: StrokeColor.Black,
                thickness: 2,
                points: [{ x: 0, y: 0, speed: 1, width: 2, direction: 0, pressure: 1 }]
            }
        ]
    }
}

function summary(): NotebookSummary {
    return {
        id: 'nb-1',
        visibleName: 'Test notebook',
        parent: '',
        lastModified: '1700000000000',
        pageCount: 3,
        folderPath: ''
    }
}

interface Harness {
    service: ReturnType<typeof createNotebookPipelineService>
    progress: PipelineProgress[]
    written: number[]
    pdfsWritten: string[]
    notesWritten: { name: string; contents: string }[]
    updateStateCalls: { remarkableId: string; syncedPageCount: number }[]
}

function createHarness(config: {
    pages: Page[]
    /** pageIndexes whose render fails (returns null) */
    failingPages?: number[]
    downloadFails?: string
    pdfBuildFails?: boolean
    /** What the parser says beside the pages */
    parsed?: Partial<Notebook>
    /** The vault refuses the page images */
    imageWriteFails?: string
    stateWriteFails?: string
    settings?: Partial<typeof DEFAULT_SETTINGS>
}): Harness {
    const progress: PipelineProgress[] = []
    const written: number[] = []
    const pdfsWritten: string[] = []
    const notesWritten: Harness['notesWritten'] = []
    const updateStateCalls: Harness['updateStateCalls'] = []

    const fakePlugin = {
        settings: { ...DEFAULT_SETTINGS, ...config.settings },
        app: { vault: {} },
        cloudService: {
            downloadDocument: (): Promise<Map<string, ArrayBuffer> | { error: string }> =>
                Promise.resolve(
                    config.downloadFails !== undefined
                        ? { error: config.downloadFails }
                        : new Map<string, ArrayBuffer>()
                )
        },
        templateService: { forDocument: (): null => null },
        syncStoreService: {
            updateState: (
                remarkableId: string,
                _lastModifiedCloud: number,
                syncedPageCount: number
            ): Promise<void> => {
                if (config.stateWriteFails) {
                    return Promise.reject(new Error(config.stateWriteFails))
                }
                updateStateCalls.push({ remarkableId, syncedPageCount })
                return Promise.resolve()
            }
        }
    } as unknown as RemarkableSyncPlugin

    const notebook: Notebook = {
        id: 'nb-1',
        visibleName: 'Test notebook',
        parent: '',
        lastModified: '1700000000000',
        pageCount: config.pages.length,
        pages: config.pages,
        ...config.parsed
    }

    const deps: PipelineDeps = {
        parseDocument: () => notebook,
        renderPage: (page): Promise<ArrayBuffer | null> =>
            Promise.resolve(
                config.failingPages?.includes(page.pageIndex) ? null : new ArrayBuffer(4)
            ),
        writePageImage: (_vault, _target, _folder, _name, pageIndex): Promise<string> => {
            if (config.imageWriteFails) {
                return Promise.reject(new Error(config.imageWriteFails))
            }
            written.push(pageIndex)
            return Promise.resolve(`path-${pageIndex}`)
        },
        buildPdf: (): Promise<ArrayBuffer | null> =>
            Promise.resolve(config.pdfBuildFails ? null : new ArrayBuffer(8)),
        writeDocumentPdf: (_vault, _target, _folder, name): Promise<string> => {
            pdfsWritten.push(name)
            return Promise.resolve(`${name}.pdf`)
        },
        writeDocumentFile: (_vault, _target, _folder, name, _data, extension): Promise<string> => {
            pdfsWritten.push(name)
            return Promise.resolve(`${name}.${extension}`)
        },
        writeMarkdownNote: (_vault, _target, _folder, name, contents): Promise<string> => {
            notesWritten.push({ name, contents })
            return Promise.resolve(`${name}.md`)
        },
        annotateSourcePdf: () =>
            Promise.resolve({
                data: new ArrayBuffer(16),
                annotatedPages: 1,
                skippedPages: 0,
                highlights: 0
            })
    }

    const service = createNotebookPipelineService(fakePlugin, deps)
    return { service, progress, written, pdfsWritten, notesWritten, updateStateCalls }
}

describe('processNotebook', () => {
    test('reports done without failures when every page renders', async () => {
        const harness = createHarness({ pages: [contentPage(0), contentPage(1)] })

        const ok = await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(ok).toBe(true)
        const done = harness.progress.at(-1)!
        expect(done.status).toBe('done')
        expect(done.failedPages).toBe(0)
        expect(harness.written).toEqual([0, 1])
        expect(harness.updateStateCalls).toEqual([{ remarkableId: 'nb-1', syncedPageCount: 2 }])
    })

    test('counts and reports pages that fail to render instead of dropping them silently', async () => {
        const harness = createHarness({
            pages: [contentPage(0), contentPage(1), contentPage(2)],
            failingPages: [1]
        })

        const ok = await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(ok).toBe(true)
        const done = harness.progress.at(-1)!
        expect(done.status).toBe('done')
        expect(done.totalPages).toBe(3)
        expect(done.failedPages).toBe(1)
        expect(harness.written).toEqual([0, 2])
    })

    test('reports an expected PDF that was not written, since the sync still counts as done', async () => {
        const harness = createHarness({
            pages: [contentPage(0)],
            pdfBuildFails: true,
            settings: { savePdf: true, saveImages: false }
        })

        const ok = await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(ok).toBe(true)
        expect(harness.progress.at(-1)).toMatchObject({
            status: 'done',
            failedPages: 0,
            wroteFiles: false,
            contentLost: true,
            warnings: ['failed to build the PDF']
        })
    })

    test('what the settings leave out is not lost', async () => {
        const harness = createHarness({
            pages: [contentPage(0)],
            settings: { savePdf: false, saveImages: false }
        })

        await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(harness.progress.at(-1)).toMatchObject({ wroteFiles: false, contentLost: false })
    })

    test.each([
        ['a page image', { imageWriteFails: 'EACCES' }, 'EACCES'],
        ['the sync state', { stateWriteFails: 'EBUSY' }, 'EBUSY']
    ])('a write that fails is a failed sync: %s', async (_what, failure, reason) => {
        const harness = createHarness({ pages: [contentPage(0)], ...failure })

        const ok = await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(ok).toBe(false)
        expect(harness.progress.at(-1)).toMatchObject({ status: 'error', error: reason })
    })

    test.each([
        [{ unreadablePages: 1 }, ['1 page could not be read, so it is missing']],
        [{ unreadablePages: 3 }, ['3 pages could not be read, so they are missing']],
        [{ missingSource: 'pdf' }, ['the reMarkable cloud did not have the original PDF']]
    ] as const)('reports what the parser lost: %p', async (parsed, warnings) => {
        for (const pages of [[contentPage(0)], []]) {
            const harness = createHarness({ pages, parsed })

            await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

            expect(harness.progress.at(-1)).toMatchObject({
                status: 'done',
                contentLost: true,
                warnings
            })
        }
    })

    test.each([
        ['no page rendered', [0], {}, false],
        ['one page rendered', [], {}, true],
        [
            'no page rendered, but the original was written',
            [0],
            { sourceDocument: { kind: 'epub', data: new ArrayBuffer(8) } },
            true
        ]
    ] as const)(
        'reports whether a file was written, and stays done: %s',
        async (_what, failingPages, parsed, wroteFiles) => {
            const harness = createHarness({
                pages: [contentPage(0)],
                failingPages: [...failingPages],
                parsed
            })

            const ok = await harness.service.processNotebook(summary(), (p) =>
                harness.progress.push(p)
            )

            expect(ok).toBe(true)
            expect(harness.progress.at(-1)).toMatchObject({ status: 'done', wroteFiles })
            expect(harness.updateStateCalls).toHaveLength(1)
        }
    )

    test('only successfully rendered pages count toward sync state', async () => {
        const harness = createHarness({
            pages: [contentPage(0), contentPage(1), contentPage(2)],
            failingPages: [0, 2]
        })

        await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(harness.updateStateCalls).toEqual([{ remarkableId: 'nb-1', syncedPageCount: 1 }])
    })

    test('reports the download failure with its reason', async () => {
        const harness = createHarness({
            pages: [contentPage(0)],
            downloadFails: 'The notebook is no longer in the reMarkable cloud'
        })

        const ok = await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(ok).toBe(false)
        expect(harness.progress.at(-1)).toMatchObject({
            status: 'error',
            error: 'The notebook is no longer in the reMarkable cloud'
        })
        expect(harness.updateStateCalls).toEqual([])
    })

    test('writes no PDF by default, so existing installs are unaffected', async () => {
        const harness = createHarness({ pages: [contentPage(0), contentPage(1)] })

        await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(harness.pdfsWritten).toEqual([])
        expect(harness.written).toEqual([0, 1])
    })

    test('writes one PDF per notebook when savePdf is enabled', async () => {
        const harness = createHarness({
            pages: [contentPage(0), contentPage(1)],
            settings: { savePdf: true }
        })

        await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(harness.pdfsWritten).toEqual(['Test notebook'])
        // Both outputs, since saveImages defaults to true
        expect(harness.written).toEqual([0, 1])
    })

    test('PDF only leaves no loose images behind', async () => {
        const harness = createHarness({
            pages: [contentPage(0), contentPage(1)],
            settings: { savePdf: true, saveImages: false }
        })

        await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(harness.pdfsWritten).toEqual(['Test notebook'])
        expect(harness.written).toEqual([])
    })

    test('sync state still counts rendered pages when only a PDF is written', async () => {
        const harness = createHarness({
            pages: [contentPage(0), contentPage(1), contentPage(2)],
            failingPages: [2],
            settings: { savePdf: true, saveImages: false }
        })

        await harness.service.processNotebook(summary(), (p) => harness.progress.push(p))

        expect(harness.updateStateCalls).toEqual([{ remarkableId: 'nb-1', syncedPageCount: 2 }])
    })
})
