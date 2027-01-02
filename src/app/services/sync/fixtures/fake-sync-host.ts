import type { DocumentListing, NotebookSummary } from '../../../domain/notebook'
import { describeListing } from '../../../domain/notebook'
import type { ProgressCallback } from '../../pipeline/notebook-pipeline.service'
import type { SingleNotebookSyncHost } from '../single-notebook-sync'

/** A listed notebook; the id defaults to the path, so two equal paths need explicit ids. */
export function listedNotebook(
    visibleName: string,
    folderPath = '',
    id = `${folderPath}/${visibleName}`
): NotebookSummary {
    return {
        id,
        visibleName,
        parent: folderPath,
        lastModified: '1700000000000',
        pageCount: 0,
        folderPath
    }
}

/**
 * A sync that renders `totalPages` pages, `failedPages` of which are lost, and
 * that has something to say about its files (`warnings`). It writes a file when
 * a page is left; `wroteFiles` says otherwise.
 */
export function syncsPages(
    totalPages: number,
    failedPages = 0,
    warnings?: readonly string[],
    wroteFiles = failedPages < totalPages
): (onProgress: ProgressCallback) => Promise<boolean> {
    return (onProgress) => {
        onProgress({ status: 'downloading', currentPage: 0, totalPages: 0 })
        onProgress({
            status: 'done',
            currentPage: totalPages,
            totalPages,
            failedPages,
            wroteFiles,
            ...(warnings ? { warnings } : {})
        })
        return Promise.resolve(true)
    }
}

/** A sync that is done, and lost `warnings` to a failure. */
export function losesContent(
    totalPages: number,
    warnings: readonly string[],
    wroteFiles: boolean
): (onProgress: ProgressCallback) => Promise<boolean> {
    return (onProgress) => {
        onProgress({
            status: 'done',
            currentPage: totalPages,
            totalPages,
            failedPages: 0,
            wroteFiles,
            contentLost: true,
            warnings
        })
        return Promise.resolve(true)
    }
}

/** A sync that fails, with or without a reason. */
export function syncFails(error?: string): (onProgress: ProgressCallback) => Promise<boolean> {
    return (onProgress) => {
        onProgress({
            status: 'error',
            currentPage: 0,
            totalPages: 0,
            ...(undefined === error ? {} : { error })
        })
        return Promise.resolve(false)
    }
}

export interface FakeSyncHost {
    readonly host: SingleNotebookSyncHost
    /** Notebooks handed to the pipeline, in order. */
    readonly synced: NotebookSummary[]
    /** How many times the cloud was asked for a listing. */
    listings(): number
}

/** The part of the plugin that a one-notebook sync uses, without Obsidian or a cloud. */
export function fakeSyncHost(options: {
    connected?: boolean
    notebooks?: NotebookSummary[]
    /** Overrides `notebooks`. */
    listing?: () => Promise<DocumentListing>
    sync?: (onProgress: ProgressCallback) => Promise<boolean>
}): FakeSyncHost {
    const synced: NotebookSummary[] = []
    let listings = 0
    return {
        synced,
        listings: () => listings,
        host: {
            isConnected: options.connected ?? true,
            cloudService: {
                listDocuments: () => {
                    listings++
                    return options.listing
                        ? options.listing()
                        : Promise.resolve(describeListing(options.notebooks ?? [], 0))
                },
                downloadDocument: () => Promise.reject(new Error('Not used')),
                downloadTemplate: () => Promise.reject(new Error('Not used'))
            },
            pipelineService: {
                processNotebook: (notebook, onProgress) => {
                    synced.push(notebook)
                    return (options.sync ?? syncsPages(1))(onProgress)
                }
            }
        }
    }
}
