import { Notice } from 'obsidian'
import type { Vault } from 'obsidian'
import { log } from '../../../utils/log'
import type { DeviceScreen } from '../../domain/device-screen'
import type { Page, SourceDocument } from '../../domain/notebook'
import type { PluginSettings } from '../../types/plugin-settings.intf'
import { renderPage } from '../renderer/page-renderer.service'
import type { DocumentTemplates } from '../template/template.service'
import { buildPdf } from './pdf-writer.service'
import type { PdfPageImage } from './pdf-writer.service'
import { annotateSourcePdf, isAnnotateFailure } from './pdf-annotator.service'
import type { AnnotateFailureReason } from './pdf-annotator.service'
import {
    ANNOTATED_SUFFIX,
    documentFileName,
    writeDocumentFile,
    writeDocumentPdf,
    writeMarkdownNote,
    writePageImage
} from './markdown-writer.service'
import { buildHighlightsNote, hasHighlights } from './highlights-markdown'
import { buildTypedTextNote, hasTypedText } from './typed-text-markdown'

/**
 * Injectable steps so the loop can be tested without OffscreenCanvas or a
 * live vault.
 */
export interface DocumentOutputDeps {
    renderPage: typeof renderPage
    writePageImage: typeof writePageImage
    writeDocumentFile: typeof writeDocumentFile
    writeDocumentPdf: typeof writeDocumentPdf
    writeMarkdownNote: typeof writeMarkdownNote
    buildPdf: typeof buildPdf
    annotateSourcePdf: typeof annotateSourcePdf
}

export const DEFAULT_DOCUMENT_OUTPUT_DEPS: DocumentOutputDeps = {
    renderPage,
    writePageImage,
    writeDocumentFile,
    writeDocumentPdf,
    writeMarkdownNote,
    buildPdf,
    annotateSourcePdf
}

export interface RenderAndWriteOptions {
    /** Content pages, already filtered for blanks */
    pages: readonly Page[]
    notebookName: string
    /** reMarkable folder hierarchy below the target folder, '' for imports */
    folderPath: string
    settings: PluginSettings
    vault: Vault
    onPageProgress: (currentPage: number, totalPages: number, failedPages: number) => void
    /** The original file, for documents built from an imported PDF or EPUB */
    sourceDocument?: SourceDocument
    /**
     * The screen the document was written on, which sets the scale from `.rm`
     * units to PDF points. Omitted for a notebook, which has no source page to
     * line up with.
     */
    deviceScreen?: DeviceScreen
    /** Where page backgrounds come from; omitted for white pages */
    templates?: DocumentTemplates | null
}

export interface RenderAndWriteResult {
    totalPages: number
    /** Content pages that failed to render and were dropped from every output */
    failedPages: number
    pdfWritten: boolean
    /** Rendered pages should have become a PDF, and it could not be built */
    pdfFailed: boolean
    /** The source file was written through to the vault unmodified */
    sourceWritten: boolean
    /** An annotated copy of the source was written */
    annotatedWritten: boolean
    /**
     * The source had ink to draw but no layer matched a source page, so no
     * annotated copy exists. Reported, since the original alone looks like a
     * successful sync of an untouched file.
     */
    annotationsUnplaced: boolean
    /** A markdown note holding the typed text was written */
    typedTextNoteWritten: boolean
    /** A markdown note listing the text highlights was written */
    highlightsNoteWritten: boolean
    /** At least one file of the document is in the vault, of any kind */
    wroteFiles: boolean
    /**
     * What is missing from the output, and why, for a caller that sees neither
     * notices nor the log: an expected PDF that was not written (the text of
     * the notice without the name of the document), ink that the annotated copy
     * does not have, a document of which no page could be rendered, or pages
     * that no enabled output shows.
     */
    warnings: readonly string[]
}

/** Suffix for the markdown note holding a document's typed text. */
const TYPED_TEXT_SUFFIX = ' (text)'

/** What the user is told when the source PDF could not be annotated. */
export const ANNOTATE_FAILURE_MESSAGES: Record<AnnotateFailureReason, string> = {
    'needs-password': 'the source PDF needs a password to open, so it could not be annotated',
    'too-large': 'the source PDF is too large to annotate (over 80 MB)',
    'unreadable': 'the source PDF could not be read, so it could not be annotated',
    'save-failed': 'the annotated PDF could not be written'
}

/** Suffix for the markdown note listing a document's text highlights. */
export const HIGHLIGHTS_SUFFIX = ' (highlights)'

/**
 * A PDF can carry JPEG and PNG natively but has no WebP filter, so a WebP
 * setting embeds JPEG instead. Loose image files keep the chosen format.
 */
export function resolvePdfImageFormat(imageFormat: PluginSettings['imageFormat']): 'jpeg' | 'png' {
    return imageFormat === 'webp' ? 'jpeg' : imageFormat
}

/**
 * Render every content page and write the enabled outputs.
 *
 * Shared by cloud sync and local .rmdoc import so both honour the same
 * settings, the same failure accounting and the same file layout.
 *
 * A page renders once in the common case. The only double-render is WebP with
 * PDF output enabled, where the loose file and the embedded copy genuinely need
 * different encodings.
 */
export async function renderAndWritePages(
    options: RenderAndWriteOptions,
    deps: DocumentOutputDeps = DEFAULT_DOCUMENT_OUTPUT_DEPS
): Promise<RenderAndWriteResult> {
    try {
        return await renderAndWrite(options, deps)
    } finally {
        // Also when a write fails: the images of templates are large.
        options.templates?.dispose()
    }
}

async function renderAndWrite(
    options: RenderAndWriteOptions,
    deps: DocumentOutputDeps
): Promise<RenderAndWriteResult> {
    const {
        pages,
        notebookName,
        folderPath,
        settings,
        vault,
        onPageProgress,
        sourceDocument,
        deviceScreen,
        templates
    } = options

    const looseFormat = settings.imageFormat
    const pdfFormat = resolvePdfImageFormat(looseFormat)
    const wantImages = settings.saveImages
    const wantPdf = settings.savePdf
    // A source-backed document never assembles page images into a PDF: the
    // source is written through instead. Rendering and buffering an encoded
    // image per page just to discard the lot held a whole book's pages in
    // memory for nothing, which is a real risk on phones.
    const assemblePdf = wantPdf && !sourceDocument
    const sameEncoding = looseFormat === pdfFormat

    const totalPages = pages.length
    let failedPages = 0
    let imagesWritten = false
    const unshownPages: Page[] = []
    const pdfPages: PdfPageImage[] = []

    for (let i = 0; i < pages.length; i++) {
        const page = pages[i]!
        onPageProgress(i + 1, totalPages, failedPages)

        const background =
            templates && page.template && (wantImages || assemblePdf)
                ? await templates.load(page.template)
                : null

        const imageData = wantImages
            ? await deps.renderPage(page, looseFormat, settings.imageQuality, background)
            : null

        let pdfData: ArrayBuffer | null = null
        if (assemblePdf) {
            pdfData =
                wantImages && sameEncoding
                    ? imageData
                    : await deps.renderPage(page, pdfFormat, settings.imageQuality, background)
        }

        // With no raster output enabled nothing is written, but the page is
        // still rendered so render failures stay visible in the reported
        // counts. Skipped for source-backed documents, whose pages feed no
        // raster output when images are off.
        const probeData =
            !wantImages && !assemblePdf && !sourceDocument
                ? await deps.renderPage(page, looseFormat, settings.imageQuality)
                : null

        const failed =
            (wantImages && !imageData) ||
            (assemblePdf && !pdfData) ||
            (!wantImages && !assemblePdf && !sourceDocument && !probeData)

        if (failed) {
            // renderPage catches its own errors and returns null; a content page
            // that yields no image was dropped, so count it instead of letting
            // it disappear silently.
            failedPages++
            log(`Page ${page.pageIndex + 1} of ${notebookName} failed to render`, 'warn')
            continue
        }

        if (wantImages && imageData) {
            await deps.writePageImage(
                vault,
                settings.targetFolder,
                folderPath,
                notebookName,
                page.pageIndex,
                imageData,
                looseFormat
            )
            imagesWritten = true
        }

        if (assemblePdf && pdfData) {
            pdfPages.push({ data: pdfData, format: pdfFormat })
        }

        // An imported PDF has its annotated copy, or a warning of its own.
        if (!wantImages && !assemblePdf && 'pdf' !== sourceDocument?.kind) {
            unshownPages.push(page)
        }
    }

    let pdfWritten = false
    let pdfFailed = false
    let sourceWritten = false
    let annotatedWritten = false
    let annotationsUnplaced = false
    let highlightsNoteWritten = false
    let typedTextNoteWritten = false
    const warnings: string[] = []
    const warn = (message: string): void => {
        warnings.push(message)
        new Notice(`${notebookName}: ${message}`)
    }

    // The ink is what matters, so a page without its background is saved all
    // the same. A notice for every document on the same template would only
    // repeat itself; the caller without notices gets it every time.
    for (const problem of templates?.problems() ?? []) {
        if (problem.isNew) warn(problem.message)
        else warnings.push(problem.message)
    }

    if (sourceDocument) {
        // A document built from an imported file. Assembling page images into a
        // PDF would throw the original away, which is the whole problem being
        // fixed here, so the source is written through instead and the ink is
        // drawn back onto it. Always, whatever `savePdf` says (ADR 0003): the
        // source is the document, and the page images carry the ink only.
        // The source keeps its own extension: an EPUB written under a
        // `.pdf` name is a file no reader can open.
        await deps.writeDocumentFile(
            vault,
            settings.targetFolder,
            folderPath,
            notebookName,
            sourceDocument.data,
            sourceDocument.kind
        )
        sourceWritten = true

        if ('pdf' === sourceDocument.kind) {
            const outcome = await deps.annotateSourcePdf(sourceDocument.data, pages, deviceScreen)
            const annotated = isAnnotateFailure(outcome) ? null : outcome
            if (annotated && annotated.annotatedPages > 0) {
                await deps.writeDocumentPdf(
                    vault,
                    settings.targetFolder,
                    folderPath,
                    `${notebookName}${ANNOTATED_SUFFIX}`,
                    annotated.data
                )
                annotatedWritten = true
                if (annotated.skippedPages > 0) {
                    warnings.push(
                        `${annotated.skippedPages} of ${pages.length} pages with ink match no page of the source PDF, so the annotated copy does not have them`
                    )
                    log(
                        `${notebookName}: ${annotated.skippedPages} layer(s) had no source page and were left out of the annotated copy`,
                        'warn'
                    )
                }
            } else if (annotated && pages.length > 0) {
                // Every layer was skipped. Before #47 this is what a
                // format 1 document did, and it went unreported.
                annotationsUnplaced = true
                warn(
                    'no annotated page could be matched to the source PDF; only the original was saved'
                )
                log(
                    `${notebookName}: ${annotated.skippedPages} layer(s) had no source page; no annotated copy written`,
                    'warn'
                )
            } else if (isAnnotateFailure(outcome)) {
                // This output is always expected; a debug-only log line
                // would let the failure masquerade as success. Each reason
                // gets its own words: a vague "may be encrypted or too
                // large" sent a reporter looking in the wrong place (#47).
                warn(`${ANNOTATE_FAILURE_MESSAGES[outcome.failure]}; the original was still saved`)
                log(
                    `${notebookName}: could not annotate the source PDF (${outcome.failure})`,
                    'warn'
                )
            }
        }
    } else if (assemblePdf && pdfPages.length > 0) {
        const pdfData = await deps.buildPdf(pdfPages)
        if (pdfData) {
            await deps.writeDocumentPdf(
                vault,
                settings.targetFolder,
                folderPath,
                notebookName,
                pdfData
            )
            pdfWritten = true
        } else {
            pdfFailed = true
            warn('failed to build the PDF')
            log(`Failed to build the PDF for ${notebookName}`, 'error')
        }
    }

    // Independent of the PDF toggle: the note is useful on its own, and the
    // text is the device's own record of what was selected.
    if (settings.saveHighlightsNote && hasHighlights(pages)) {
        await deps.writeMarkdownNote(
            vault,
            settings.targetFolder,
            folderPath,
            `${notebookName}${HIGHLIGHTS_SUFFIX}`,
            buildHighlightsNote({
                documentName: notebookName,
                pages,
                ...(annotatedWritten
                    ? {
                          annotatedFileName: documentFileName(
                              `${notebookName}${ANNOTATED_SUFFIX}`,
                              'pdf'
                          )
                      }
                    : {})
            })
        )
        highlightsNoteWritten = true
    }

    // Typed text is written as text rather than drawn into the page, which is
    // the whole point: Obsidian can only search and link what is text.
    if (settings.saveTypedTextNote && hasTypedText(pages)) {
        await deps.writeMarkdownNote(
            vault,
            settings.targetFolder,
            folderPath,
            `${notebookName}${TYPED_TEXT_SUFFIX}`,
            buildTypedTextNote({ documentName: notebookName, pages })
        )
        typedTextNoteWritten = true
    }

    // The settings allow this, so it is no failure. But a page count alone
    // reads as if these pages were saved.
    const inNoFile = unshownPages.filter(
        (page) =>
            !(typedTextNoteWritten && hasTypedText([page])) &&
            !(highlightsNoteWritten && hasHighlights([page]))
    ).length
    if (inNoFile > 0) {
        // Page images are never assembled into a PDF for an imported document.
        const reason = sourceDocument
            ? '"Save images" is off'
            : '"Save images" and "Save as PDF" are off'
        warnings.push(
            `what was written on ${inNoFile} ${1 === inNoFile ? 'page' : 'pages'} is in no file, because ${reason}`
        )
    }

    const otherFiles = [
        sourceWritten && 'the original',
        annotatedWritten && 'the annotated copy',
        highlightsNoteWritten && 'the highlights note',
        typedTextNoteWritten && 'the typed text note'
    ].filter((file) => false !== file)
    if (totalPages > 0 && failedPages === totalPages && otherFiles.length > 0) {
        warnings.push(
            `no page could be rendered, so only this was written: ${otherFiles.join(', ')}`
        )
    }

    return {
        totalPages,
        failedPages,
        pdfWritten,
        pdfFailed,
        sourceWritten,
        annotatedWritten,
        annotationsUnplaced,
        highlightsNoteWritten,
        typedTextNoteWritten,
        wroteFiles: imagesWritten || pdfWritten || otherFiles.length > 0,
        warnings
    }
}
