import { Notice } from 'obsidian'
import { log } from '../../../utils/log'
import type { RemarkableSyncPlugin } from '../../plugin'
import type { Notebook, NotebookSummary } from '../../domain/notebook'
import { parseCloudTimestamp } from '../../domain/sync-state'
import { pageHasContent } from '../parser/rm-file-parser'
import { parseDocument } from '../parser/document-parser.service'
import {
    PAGE_RENDERING_UNSUPPORTED_MESSAGE,
    isPageRenderingSupported,
    renderPage
} from '../renderer/page-renderer.service'
import {
    writeDocumentFile,
    writeDocumentPdf,
    writeMarkdownNote,
    writePageImage
} from '../output/markdown-writer.service'
import { buildPdf } from '../output/pdf-writer.service'
import { annotateSourcePdf } from '../output/pdf-annotator.service'
import { renderAndWritePages } from '../output/document-output.service'

export type PipelineStatus = 'idle' | 'downloading' | 'parsing' | 'rendering' | 'done' | 'error'

export interface PipelineProgress {
    status: PipelineStatus
    currentPage: number
    totalPages: number
    /** Content pages that failed to render and were dropped from the output */
    failedPages?: number
    /** With `done`: at least one file of the document is in the vault */
    wroteFiles?: boolean
    /**
     * With `done`: a failure kept something out of the vault: pages that could
     * not be read, a missing original, a PDF that could not be built. Not set
     * for what the settings leave out.
     */
    contentLost?: boolean
    /** With `done`: content or an expected PDF that was not written, and why */
    warnings?: readonly string[]
    error?: string
}

export type ProgressCallback = (progress: PipelineProgress) => void

export interface NotebookPipelineService {
    processNotebook(notebook: NotebookSummary, onProgress: ProgressCallback): Promise<boolean>
}

/**
 * Injectable pipeline steps so the orchestration (progress reporting, failed
 * page counting, sync-state updates) can be tested without OffscreenCanvas or
 * a live vault.
 */
export interface PipelineDeps {
    parseDocument: typeof parseDocument
    renderPage: typeof renderPage
    writePageImage: typeof writePageImage
    writeDocumentFile: typeof writeDocumentFile
    writeDocumentPdf: typeof writeDocumentPdf
    writeMarkdownNote: typeof writeMarkdownNote
    buildPdf: typeof buildPdf
    annotateSourcePdf: typeof annotateSourcePdf
}

/**
 * What the cloud holds of a document and the output will not have. The parser
 * only logs it, so without this a sync that lost a page would look clean.
 */
function describeLosses({ unreadablePages = 0, missingSource }: Notebook): string[] {
    const losses: string[] = []
    if (unreadablePages > 0) {
        losses.push(
            1 === unreadablePages
                ? '1 page could not be read, so it is missing'
                : `${unreadablePages} pages could not be read, so they are missing`
        )
    }
    if (missingSource) {
        losses.push(`the reMarkable cloud did not have the original ${missingSource.toUpperCase()}`)
    }
    return losses
}

export function createNotebookPipelineService(
    plugin: RemarkableSyncPlugin,
    deps: PipelineDeps = {
        parseDocument,
        renderPage,
        writePageImage,
        writeDocumentFile,
        writeDocumentPdf,
        writeMarkdownNote,
        buildPdf,
        annotateSourcePdf
    }
): NotebookPipelineService {
    async function processNotebook(
        notebook: NotebookSummary,
        onProgress: ProgressCallback
    ): Promise<boolean> {
        const { settings } = plugin

        if (!isPageRenderingSupported()) {
            onProgress({
                status: 'error',
                currentPage: 0,
                totalPages: 0,
                error: PAGE_RENDERING_UNSUPPORTED_MESSAGE
            })
            return false
        }

        try {
            // Step 1: Download
            onProgress({ status: 'downloading', currentPage: 0, totalPages: 0 })
            const files = await plugin.cloudService.downloadDocument(notebook.id)
            if (!(files instanceof Map)) {
                onProgress({
                    status: 'error',
                    currentPage: 0,
                    totalPages: 0,
                    error: files.error
                })
                return false
            }

            // Step 2: Parse
            onProgress({ status: 'parsing', currentPage: 0, totalPages: 0 })
            const parsed = deps.parseDocument(files, notebook.id)
            if (!parsed) {
                onProgress({
                    status: 'error',
                    currentPage: 0,
                    totalPages: 0,
                    error: 'Parse failed'
                })
                return false
            }

            const losses = describeLosses(parsed)

            // Filter out blank pages
            const contentPages = parsed.pages.filter(pageHasContent)

            // A source-backed document with no annotated pages still has its
            // original to write; skipping it here silently lost the source.
            const writesSourceOnly = undefined !== parsed.sourceDocument
            if (contentPages.length === 0 && !writesSourceOnly) {
                new Notice(`${notebook.visibleName}: No pages with content found`)
                onProgress({
                    status: 'done',
                    currentPage: 0,
                    totalPages: 0,
                    ...(losses.length > 0 ? { contentLost: true, warnings: losses } : {})
                })
                return true
            }

            // Step 3: Render each page and write the enabled outputs
            const output = await renderAndWritePages(
                {
                    pages: contentPages,
                    notebookName: notebook.visibleName,
                    folderPath: notebook.folderPath,
                    settings,
                    vault: plugin.app.vault,
                    ...(parsed.sourceDocument ? { sourceDocument: parsed.sourceDocument } : {}),
                    ...(parsed.deviceScreen ? { deviceScreen: parsed.deviceScreen } : {}),
                    templates: plugin.templateService.forDocument(),
                    onPageProgress: (currentPage, total, failed) =>
                        onProgress({
                            status: 'rendering',
                            currentPage,
                            totalPages: total,
                            failedPages: failed
                        })
                },
                deps
            )
            const { totalPages, failedPages, wroteFiles, warnings } = output

            onProgress({
                status: 'done',
                currentPage: totalPages,
                totalPages,
                failedPages,
                wroteFiles,
                contentLost: losses.length > 0 || output.pdfFailed,
                warnings: [...losses, ...warnings]
            })
            if (failedPages > 0) {
                new Notice(
                    `${notebook.visibleName}: Processed ${totalPages - failedPages}/${totalPages} pages — ${failedPages} page${failedPages === 1 ? '' : 's'} failed to render`
                )
            } else {
                new Notice(`${notebook.visibleName}: Processed ${totalPages} pages`)
            }

            // Update sync state; only successfully rendered pages are counted
            // Store what the CLOUD said, never a local clock. This value is
            // the basis of the next sync decision, so a fallback of
            // `Date.now()` would record a timestamp the cloud never issued and
            // make the comparison meaningless. 0 means "unknown", which leaves
            // the notebook eligible to sync again rather than silently stuck.
            const lastModifiedCloud = parseCloudTimestamp(notebook.lastModified) ?? 0
            await plugin.syncStoreService.updateState(
                notebook.id,
                lastModifiedCloud,
                totalPages - failedPages
            )

            return true
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unknown error'
            log(`Pipeline failed for ${notebook.visibleName}`, 'error', error)
            onProgress({ status: 'error', currentPage: 0, totalPages: 0, error: message })
            new Notice(`Error processing ${notebook.visibleName}: ${message}`)
            return false
        }
    }

    return { processNotebook }
}
