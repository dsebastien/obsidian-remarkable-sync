import { describe, expect, test } from 'bun:test'
import type { NotebookSummary } from './notebook'
import { findNotebooks, nearNotebooks, notebookPathToType } from './notebook-lookup'

function nb(visibleName: string, folderPath = '', id?: string): NotebookSummary {
    return {
        id: id ?? `${folderPath}|${visibleName}`,
        visibleName,
        parent: folderPath,
        lastModified: '1700000000000',
        pageCount: 0,
        folderPath
    }
}

/** The cloud can list an entry whose metadata has no name, or one that is no text. */
function withoutName(visibleName: unknown, folderPath = ''): NotebookSummary {
    const entry = nb('', folderPath, 'no name')
    Reflect.set(entry, 'visibleName', visibleName)
    return entry
}

const rootWork = nb('Work')
const folderWork = nb('Work', 'Folder')
const deepWork = nb('Work', 'Folder/Sub')
const journal = nb('My journal', 'Folder')

describe('findNotebooks', () => {
    const all = [rootWork, folderWork, deepWork, journal]

    test('an exact name', () => {
        expect(findNotebooks(all, 'My journal')).toEqual([journal])
    })

    test('a full path, with or without a leading slash', () => {
        expect(findNotebooks(all, 'Folder/My journal')).toEqual([journal])
        expect(findNotebooks(all, '/Folder/My journal')).toEqual([journal])
        expect(findNotebooks(all, 'Folder/Sub/Work')).toEqual([deepWork])
    })

    test('a name alone matches in every folder, the root included', () => {
        expect(findNotebooks(all, 'Work')).toEqual([rootWork, folderWork, deepWork])
    })

    test('a leading slash names the notebook at the root only', () => {
        expect(findNotebooks(all, '/Work')).toEqual([rootWork])
    })

    test.each(['work', 'My journa', 'My journal ', 'Sub/Work', 'Folder', 'Folder/', '/', ''])(
        'nothing for %p: no other case, no part, no folder',
        (wanted) => {
            expect(findNotebooks(all, wanted)).toEqual([])
        }
    )

    test('two notebooks with the same full path both match', () => {
        const one = nb('Work', 'Folder', 'one')
        const two = nb('Work', 'Folder', 'two')
        expect(findNotebooks([one, two], 'Folder/Work')).toEqual([one, two])
        expect(findNotebooks([one, two], '/Folder/Work')).toEqual([one, two])
    })

    test('a slash can also be a part of the name', () => {
        const slashed = nb('Folder/Work', 'Other')
        expect(findNotebooks([slashed], 'Folder/Work')).toEqual([slashed])
        expect(findNotebooks([slashed, folderWork], 'Folder/Work')).toEqual([slashed, folderWork])
        expect(findNotebooks([slashed, folderWork], '/Folder/Work')).toEqual([folderWork])
        expect(findNotebooks([nb('/Work', 'Other')], '/Work')).toHaveLength(1)
    })

    test('an accent matches however it is encoded', () => {
        const cafe = nb('Caf\u00e9')
        expect(findNotebooks([cafe], 'Cafe\u0301')).toEqual([cafe])
    })
})

describe('notebookPathToType', () => {
    test('a leading slash at the root, none in a folder', () => {
        const all = [rootWork, folderWork]
        expect(notebookPathToType(rootWork, all)).toBe('/Work')
        expect(notebookPathToType(folderWork, all)).toBe('Folder/Work')
    })

    test('the path finds exactly its notebook, whatever the names hold', () => {
        const all = [
            rootWork,
            folderWork,
            deepWork,
            journal,
            nb('Folder/Work', 'Other'),
            nb('/Work'),
            nb('/Work', 'Other'),
            nb('Work', '/Folder'),
            nb('true'),
            nb('true', 'Folder')
        ]
        for (const notebook of all) {
            expect(findNotebooks(all, notebookPathToType(notebook, all))).toEqual([notebook])
        }
    })
})

describe('an entry whose name is not a text', () => {
    test.each([
        [undefined, 'undefined'],
        [null, 'null'],
        [42, '42']
    ])('%p is skipped', (visibleName, asText) => {
        const all = [
            withoutName(visibleName),
            rootWork,
            withoutName(visibleName, 'Folder'),
            journal
        ]

        expect(findNotebooks(all, 'Work')).toEqual([rootWork])
        expect(findNotebooks(all, '/Work')).toEqual([rootWork])
        expect(findNotebooks(all, `Folder/${asText}`)).toEqual([])
        expect(nearNotebooks(all, 'Wrok')).toEqual([rootWork])
        expect(nearNotebooks(all, `Folder/${asText}`)).toEqual([])
        expect(notebookPathToType(rootWork, all)).toBe('/Work')
        expect(notebookPathToType(journal, all)).toBe('Folder/My journal')
    })
})

describe('nearNotebooks', () => {
    const all = [rootWork, folderWork, journal, nb('Groceries'), nb('Résumé 2026')]

    test.each([
        ['Wrok', [rootWork, folderWork]],
        ['work', [rootWork, folderWork]],
        ['/work', [rootWork, folderWork]],
        ['My Journal', [journal]],
        ['MY JOURNAL', [journal]],
        ['journal', [journal]],
        ['Folder/My journl', [journal]],
        ['resume 2026', [nb('Résumé 2026')]]
    ])('%p is near', (wanted, expected) => {
        expect(nearNotebooks(all, wanted)).toEqual(expected)
    })

    test('a notebook that moved to another folder is near', () => {
        expect(nearNotebooks(all, 'Old folder/My journal')).toEqual([journal])
    })

    test.each(['Quarterly planning', 'xyz', 'W', ''])('nothing is near %p', (wanted) => {
        expect(nearNotebooks(all, wanted)).toEqual([])
    })

    test('the closest comes first, and the list is short', () => {
        const many = [
            nb('Meeting notes of the whole team'),
            nb('Meetings'),
            ...Array.from({ length: 20 }, (_, i) => nb(`Meeting ${i + 10}`))
        ]
        const near = nearNotebooks(many, 'Meeting')
        expect(near).toHaveLength(5)
        expect(near[0]!.visibleName).toBe('Meetings')
        expect(near.map((n) => n.visibleName)).not.toContain('Meeting notes of the whole team')
    })

    test('two notebooks with the same full path are suggested once', () => {
        const twins = [nb('Work', 'Folder', 'one'), nb('Work', 'Folder', 'two')]
        expect(nearNotebooks(twins, 'Wrok')).toEqual([twins[0]!])
    })

    test('a very long name is answered at once', () => {
        const started = performance.now()
        expect(nearNotebooks(all, 'x'.repeat(200_000))).toEqual([])
        expect(performance.now() - started).toBeLessThan(500)
    })
})
