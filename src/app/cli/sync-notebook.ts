import type { CliData, CliFlags } from 'obsidian'
import type { NotebookSummary } from '../domain/notebook'
import { findNotebooks, nearNotebooks, notebookPathToType } from '../domain/notebook-lookup'
import type { SingleNotebookSyncHost } from '../services/sync/single-notebook-sync'
import { listSyncableNotebooks, syncSingleNotebook } from '../services/sync/single-notebook-sync'
import { log } from '../../utils/log'

/**
 * `sync-notebook` on the Obsidian command line: the "Sync a notebook" command
 * for a script or an agent, with a name instead of the picker.
 */

export const SYNC_NOTEBOOK_CLI_COMMAND = 'remarkable-synchronizer:sync-notebook'

export const SYNC_NOTEBOOK_CLI_DESCRIPTION = 'Sync one reMarkable notebook by its name'

export const SYNC_NOTEBOOK_CLI_FLAGS: CliFlags = {
    name: {
        value: '<name or full path>',
        description: 'Exact name of the notebook, or its full path: Folder/My journal',
        required: true
    }
}

const USAGE = `Usage: obsidian ${SYNC_NOTEBOOK_CLI_COMMAND} name="Folder/My journal"`

/** What Obsidian passes for a flag without a value. */
const FLAG_WITHOUT_VALUE = 'true'

/**
 * Sync the notebook that `params.name` names, and wait for the end.
 *
 * Answers with one line: what was synced, or `Error: ` and why not. Never
 * throws: the caller is a program that reads only this text.
 */
export async function syncNotebookFromCli(
    host: SingleNotebookSyncHost,
    params: CliData
): Promise<string> {
    let answer: string
    try {
        answer = await syncByName(host, params['name'])
    } catch (error) {
        log('Failed to sync from the command line', 'error', error)
        answer =
            'Error: The sync stopped unexpectedly; the developer console of Obsidian has the details'
    }
    return answer.replace(/\s*[\r\n]+\s*/g, ' ')
}

async function syncByName(host: SingleNotebookSyncHost, name: string | undefined): Promise<string> {
    if (undefined === name || '' === name.trim()) {
        return `Error: The name of the notebook is missing. ${USAGE}`
    }
    if (FLAG_WITHOUT_VALUE === name) {
        return `Error: The name of the notebook is missing (for a notebook that is called "true", give its full path: name="/true"). ${USAGE}`
    }

    const listed = await listSyncableNotebooks(host)
    if ('error' in listed) {
        return `Error: ${withoutCredentials(listed.error)}`
    }

    const { notebooks } = listed
    const matches = findNotebooks(notebooks, name)
    const [notebook] = matches
    if (!notebook) {
        return `Error: ${describeNoMatch(name, notebooks)}`
    }
    if (matches.length > 1) {
        return `Error: ${describeSeveralMatches(name, matches, notebooks)}`
    }

    const path = notebookPathToType(notebook, notebooks)
    const result = await syncSingleNotebook(host, notebook)
    if ('error' in result) {
        return `Error: Could not sync "${path}": ${withoutCredentials(result.error)}`
    }
    const { totalPages, failedPages, wroteFiles, contentLost } = result
    // Obsidian shows these as notices or only logs them, and the caller sees
    // neither. Without them, a PDF that is not there would look like a clean
    // sync.
    const warnings = result.warnings.map((warning) => `. Warning: ${warning}`).join('')
    // The pipeline is done, also when a failure left nothing to write. Whoever
    // asked for the notebook got nothing, and reads the first word.
    const noPageRendered = totalPages > 0 && failedPages === totalPages
    if (!wroteFiles && (noPageRendered || contentLost)) {
        const reason = noPageRendered ? describeNoPage(totalPages) : 'no file was written'
        return `Error: Could not sync "${path}": ${reason}${warnings}`
    }
    return `Synced "${path}": ${describePages(totalPages, failedPages)}${warnings}`
}

function describeNoMatch(name: string, notebooks: readonly NotebookSummary[]): string {
    const near = nearNotebooks(notebooks, name).map((nb) => notebookPathToType(nb, notebooks))
    const suggestion = near.length > 0 ? ` Did you mean: ${quoted(near)}?` : ''
    return `No notebook is called "${name}"; the name must match exactly.${suggestion}`
}

function describeSeveralMatches(
    name: string,
    matches: readonly NotebookSummary[],
    notebooks: readonly NotebookSummary[]
): string {
    const usable: string[] = []
    const shared = new Map<string, number>()
    for (const match of matches) {
        const path = notebookPathToType(match, notebooks)
        const found = findNotebooks(notebooks, path).length
        if (found > 1) {
            shared.set(path, found)
        } else {
            usable.push(path)
        }
    }

    const parts = [`${matches.length} notebooks match "${name}"; nothing was synced.`]
    if (usable.length > 0) {
        parts.push(`Use the full path: ${quoted(usable)}.`)
    }
    for (const [path, count] of shared) {
        parts.push(
            `${count} notebooks have the full path "${path}", so no name can tell them apart: rename one of them on the reMarkable, or sync it from the panel in Obsidian.`
        )
    }
    return parts.join(' ')
}

function describePages(total: number, failed: number): string {
    return failed > 0
        ? `${total - failed} of ${pages(total)}; ${pages(failed)} failed to render`
        : pages(total)
}

function describeNoPage(total: number): string {
    return 1 === total
        ? 'its only page with content could not be rendered'
        : `none of its ${total} pages could be rendered`
}

function pages(count: number): string {
    return `${count} ${1 === count ? 'page' : 'pages'}`
}

function quoted(paths: readonly string[]): string {
    return paths.map((path) => `"${path}"`).join(', ')
}

/**
 * A reason can repeat the message of any error, and the answer goes to a
 * terminal, a log or a chat. Tokens are JSON Web Tokens, which start with
 * `eyJ`. An address is replaced as a whole: everything up to the next space.
 */
function withoutCredentials(reason: string): string {
    return reason
        .replace(/https?:\S+/gi, (address) => `[address]${punctuationAfter(address)}`)
        .replace(/\beyJ[\w.-]*/g, '[hidden]')
        .replace(/\bBearer\s+[^\s"',]+/gi, 'Bearer [hidden]')
}

/** What opens a bracket or a quote, by what closes it. */
const OPENED_BY: Readonly<Record<string, string>> = {
    ')': '(',
    ']': '[',
    '}': '{',
    '>': '<',
    '"': '"',
    "'": "'",
    '`': '`'
}

/**
 * The punctuation at the end of `text`, an address with what follows it up to
 * the next space, that belongs to the sentence around it. A bracket or a quote
 * that opens inside the address also closes there.
 */
function punctuationAfter(text: string): string {
    const [marks = ''] = /[.,;:!?)\]}>"'`]*$/.exec(text) ?? []
    const address = text.slice(0, text.length - marks.length)
    const lastOfAddress = [...marks].findLastIndex((mark) => {
        const opening = OPENED_BY[mark]
        return undefined !== opening && address.includes(opening)
    })
    return marks.slice(lastOfAddress + 1)
}
