import type { NotebookSummary } from '../../domain/notebook'
import type { RemarkableSyncPlugin } from '../../plugin'
import { log } from '../../../utils/log'

/**
 * Sync ONE notebook that the user names: what the "Sync a notebook" command
 * and the command line share. Each of them adds only its own way to choose the
 * notebook and to answer (notices and a picker, or text).
 */

/** The part of the plugin that syncing one notebook uses. */
export type SingleNotebookSyncHost = Pick<
    RemarkableSyncPlugin,
    'isConnected' | 'cloudService' | 'pipelineService'
>

/** The notebooks to choose from (never empty), or why there are none. */
export type SyncableNotebooks =
    { readonly notebooks: NotebookSummary[] } | { readonly error: string }

/** What a sync produced, or why it failed. */
export type SingleNotebookSyncResult = SyncedPages | { readonly error: string }

interface SyncedPages {
    readonly totalPages: number
    readonly failedPages: number
    /** At least one file of the notebook is in the vault. */
    readonly wroteFiles: boolean
    /** A failure, not a setting, kept something out of the vault. */
    readonly contentLost: boolean
    /** What is missing from the output, and why. */
    readonly warnings: readonly string[]
}

/**
 * List the notebooks that can be synced now.
 *
 * A listing with an error is refused as a whole, also when it is partial: the
 * notebook the user means can be one of those it could not read.
 *
 * @param onFetch called when the cloud is about to be asked, which takes a while
 */
export async function listSyncableNotebooks(
    host: SingleNotebookSyncHost,
    onFetch: () => void = () => {}
): Promise<SyncableNotebooks> {
    if (!host.isConnected) {
        return { error: 'Not connected to reMarkable cloud' }
    }

    onFetch()
    const listing = await host.cloudService.listDocuments()

    if (listing.error) {
        return { error: `Could not list notebooks: ${listing.error}` }
    }
    if (listing.notebooks.length === 0) {
        return { error: 'No notebooks found' }
    }
    return { notebooks: listing.notebooks }
}

/** Sync one notebook, and wait for the end. */
export async function syncSingleNotebook(
    host: SingleNotebookSyncHost,
    notebook: NotebookSummary
): Promise<SingleNotebookSyncResult> {
    let pages: SyncedPages = {
        totalPages: 0,
        failedPages: 0,
        wroteFiles: false,
        contentLost: false,
        warnings: []
    }
    let error = 'Sync failed'

    // The boolean decides, not the last progress: the pipeline reports "done"
    // before it stores the sync state, which can still fail.
    const ok = await host.pipelineService.processNotebook(notebook, (progress) => {
        if (progress.status === 'done') {
            pages = {
                totalPages: progress.totalPages,
                failedPages: progress.failedPages ?? 0,
                wroteFiles: progress.wroteFiles ?? false,
                contentLost: progress.contentLost ?? false,
                warnings: progress.warnings ?? []
            }
            log(`Synced ${notebook.visibleName}`, 'info')
        } else if (progress.status === 'error') {
            error = progress.error ?? error
            log(`Failed to sync ${notebook.visibleName}: ${progress.error}`, 'error')
        }
    })
    return ok ? pages : { error }
}
