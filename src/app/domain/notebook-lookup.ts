import type { NotebookSummary } from './notebook'
import { notebookDisplayPath } from './notebook'

/**
 * Find a notebook by what someone typed on a command line, where nobody can
 * pick from a list. Exact matches only: a wrong guess would sync the wrong
 * notebook, and nobody would see it.
 */

/** The same letters can be encoded in two ways (an accent apart or not). */
function sameEncoding(text: string): string {
    return text.normalize('NFC')
}

/**
 * The notebooks that somebody can name. The metadata in the cloud can lack a
 * name, or hold one that is no text, and the listing hands it on as it is. One
 * such entry must not stop the search for all the others.
 */
function withName(notebooks: readonly NotebookSummary[]): NotebookSummary[] {
    return notebooks.filter((nb) => 'string' === typeof nb.visibleName)
}

/** The path from the root, with the leading slash that no short form has. */
function fullPath(notebook: NotebookSummary): string {
    return `/${sameEncoding(notebookDisplayPath(notebook))}`
}

/**
 * Every notebook whose name or full path (folders plus name) is `wanted`.
 *
 * A leading slash says that `wanted` is a full path, so `/Work` is only the
 * notebook at the root while `Work` also is the one in `Folder`. A name can
 * hold a slash itself, so without such a path the slash is a part of a name.
 */
export function findNotebooks(
    notebooks: readonly NotebookSummary[],
    wanted: string
): NotebookSummary[] {
    const text = sameEncoding(wanted)
    const named = withName(notebooks)
    if (text.startsWith('/')) {
        const byPath = named.filter((nb) => fullPath(nb) === text)
        if (byPath.length > 0) {
            return byPath
        }
    }
    return named.filter(
        (nb) =>
            sameEncoding(nb.visibleName) === text || sameEncoding(notebookDisplayPath(nb)) === text
    )
}

/**
 * The path to show for a notebook, such that `findNotebooks` finds that
 * notebook alone: with a leading slash at the root, and in a folder only when
 * something else matches the path without it. Two notebooks with the same full
 * path are the exception: no path tells them apart.
 */
export function notebookPathToType(
    notebook: NotebookSummary,
    notebooks: readonly NotebookSummary[]
): string {
    const short = notebookDisplayPath(notebook)
    if (notebook.folderPath) {
        const [found, ...others] = findNotebooks(notebooks, short)
        if (found === notebook && others.length === 0) {
            return short
        }
    }
    return `/${short}`
}

/** How many notebooks a "did you mean" may name. */
const MAX_NEAR_NOTEBOOKS = 5

/** Shorter texts are a part of too many names to mean something. */
const MIN_PART_LENGTH = 3

/**
 * Notebooks whose name or path looks like `wanted`, the closest first. For an
 * error message only: never sync what this returns.
 */
export function nearNotebooks(
    notebooks: readonly NotebookSummary[],
    wanted: string
): NotebookSummary[] {
    const text = comparable(wanted.replace(/^\//, ''))
    const near = new Map<string, { notebook: NotebookSummary; distance: number }>()
    for (const notebook of withName(notebooks)) {
        const distance = Math.min(
            distanceIfNear(text, comparable(notebook.visibleName)),
            distanceIfNear(text, comparable(notebookDisplayPath(notebook)))
        )
        const path = fullPath(notebook)
        if (distance !== Infinity && !near.has(path)) {
            near.set(path, { notebook, distance })
        }
    }
    return [...near.values()]
        .sort((a, b) => a.distance - b.distance)
        .slice(0, MAX_NEAR_NOTEBOOKS)
        .map(({ notebook }) => notebook)
}

function comparable(text: string): string {
    return sameEncoding(text).toLowerCase()
}

/** Edits between two texts, or Infinity when they do not look alike. */
function distanceIfNear(a: string, b: string): number {
    const [shorter, longer] = a.length < b.length ? [a, b] : [b, a]
    const missing = longer.length - shorter.length
    if (shorter.length >= MIN_PART_LENGTH && longer.includes(shorter)) {
        return missing
    }
    const allowed = Math.floor(longer.length / 3)
    if (missing > allowed) {
        return Infinity
    }
    const distance = editDistance(a, b)
    return distance <= allowed ? distance : Infinity
}

/** Letters to add, remove, replace or swap with their neighbour to go from `a` to `b`. */
function editDistance(a: string, b: string): number {
    let beforePrevious: number[] = []
    let previous = Array.from({ length: b.length + 1 }, (_, column) => column)
    for (let row = 1; row <= a.length; row++) {
        const current = [row]
        for (let column = 1; column <= b.length; column++) {
            const same = a[row - 1] === b[column - 1]
            let edits = Math.min(
                previous[column]! + 1,
                current[column - 1]! + 1,
                previous[column - 1]! + (same ? 0 : 1)
            )
            if (
                row > 1 &&
                column > 1 &&
                a[row - 1] === b[column - 2] &&
                a[row - 2] === b[column - 1]
            ) {
                edits = Math.min(edits, beforePrevious[column - 2]! + 1)
            }
            current.push(edits)
        }
        beforePrevious = previous
        previous = current
    }
    return previous[b.length]!
}
