import { Platform } from 'obsidian'
import type { RemarkableSyncPlugin } from '../plugin'
import type { SingleNotebookSyncHost } from '../services/sync/single-notebook-sync'
import { log } from '../../utils/log'
import {
    SYNC_NOTEBOOK_CLI_COMMAND,
    SYNC_NOTEBOOK_CLI_DESCRIPTION,
    SYNC_NOTEBOOK_CLI_FLAGS,
    syncNotebookFromCli
} from './sync-notebook'

export type CliHost = SingleNotebookSyncHost & Pick<RemarkableSyncPlugin, 'registerCliHandler'>

/**
 * Register the commands of the Obsidian command line, which only the desktop
 * app has.
 *
 * Obsidian throws on a command that is registered already (a previous load
 * that did not end), and offers no way to replace it. The plugin works without
 * its command line, so nothing here may stop it from loading.
 */
export function registerCliCommands(plugin: CliHost): void {
    if (!Platform.isDesktopApp) {
        return
    }
    try {
        plugin.registerCliHandler(
            SYNC_NOTEBOOK_CLI_COMMAND,
            SYNC_NOTEBOOK_CLI_DESCRIPTION,
            SYNC_NOTEBOOK_CLI_FLAGS,
            (params) => syncNotebookFromCli(plugin, params)
        )
    } catch (error) {
        log('Could not register the command line, continuing without it', 'warn', error)
    }
}
