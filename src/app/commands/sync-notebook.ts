import { FuzzySuggestModal, Notice } from 'obsidian'
import type { App, FuzzyMatch } from 'obsidian'
import type { RemarkableSyncPlugin } from '../plugin'
import type { NotebookSummary } from '../domain/notebook'
import { notebookDisplayPath } from '../domain/notebook'
import type { SingleNotebookSyncHost } from '../services/sync/single-notebook-sync'
import { listSyncableNotebooks, syncSingleNotebook } from '../services/sync/single-notebook-sync'
import { log } from '../../utils/log'

class NotebookSuggestModal extends FuzzySuggestModal<NotebookSummary> {
    private readonly notebooks: NotebookSummary[]
    private readonly onChoose: (notebook: NotebookSummary) => void

    constructor(
        app: App,
        notebooks: NotebookSummary[],
        onChoose: (notebook: NotebookSummary) => void
    ) {
        super(app)
        this.notebooks = notebooks
        this.onChoose = onChoose
        this.setPlaceholder('Select a notebook to sync...')
    }

    override getItems(): NotebookSummary[] {
        return this.notebooks
    }

    override getItemText(item: NotebookSummary): string {
        return notebookDisplayPath(item)
    }

    override onChooseItem(item: NotebookSummary, _evt: MouseEvent | KeyboardEvent): void {
        this.onChoose(item)
    }

    override renderSuggestion(match: FuzzyMatch<NotebookSummary>, el: HTMLElement): void {
        super.renderSuggestion(match, el)
    }
}

export async function syncNotebook(
    plugin: SingleNotebookSyncHost & Pick<RemarkableSyncPlugin, 'app'>
): Promise<void> {
    try {
        const listed = await listSyncableNotebooks(plugin, () => {
            new Notice('Fetching notebook list...')
        })
        if ('error' in listed) {
            new Notice(listed.error)
            return
        }

        new NotebookSuggestModal(plugin.app, listed.notebooks, (notebook) => {
            new Notice(`Syncing ${notebook.visibleName}...`)
            void syncSingleNotebook(plugin, notebook)
        }).open()
    } catch (error) {
        log('Failed to fetch notebooks for sync', 'error', error)
        new Notice('Failed to fetch notebook list')
    }
}
