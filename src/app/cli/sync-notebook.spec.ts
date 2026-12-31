import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { NotebookSummary } from '../domain/notebook'
import { failedListing } from '../domain/notebook'
import {
    fakeSyncHost,
    listedNotebook,
    losesContent,
    syncFails,
    syncsPages
} from '../services/sync/fixtures/fake-sync-host'
import { syncNotebookFromCli } from './sync-notebook'

const rootWork = listedNotebook('Work')
const folderWork = listedNotebook('Work', 'Folder')
const journal = listedNotebook('My journal', 'Folder')
const library = [rootWork, folderWork, journal]

const USAGE = 'Usage: obsidian remarkable-synchronizer:sync-notebook name="Folder/My journal"'

const debugSpy = spyOn(console, 'debug')
const errorSpy = spyOn(console, 'error')

beforeEach(() => {
    debugSpy.mockReset()
    debugSpy.mockImplementation(() => {})
    errorSpy.mockReset()
    errorSpy.mockImplementation(() => {})
})

afterEach(() => {
    debugSpy.mockReset()
    errorSpy.mockReset()
})

/** Ask for `name` among `notebooks`; gives the answer and what was synced. */
async function ask(
    name: string,
    notebooks: NotebookSummary[] = library,
    sync = syncsPages(12)
): Promise<{ answer: string; synced: NotebookSummary[] }> {
    const fake = fakeSyncHost({ notebooks, sync })
    const answer = await syncNotebookFromCli(fake.host, { name })
    return { answer, synced: fake.synced }
}

/** The texts between quotes that follow `label`. */
function quotedAfter(answer: string, label: string): string[] {
    const [, rest = ''] = answer.split(label)
    return [...(rest.split('.')[0] ?? '').matchAll(/"([^"]+)"/g)].map((match) => match[1]!)
}

describe('finding the notebook', () => {
    test.each([
        ['My journal', journal, 'Folder/My journal'],
        ['Folder/My journal', journal, 'Folder/My journal'],
        ['/Folder/My journal', journal, 'Folder/My journal'],
        ['Folder/Work', folderWork, 'Folder/Work'],
        ['/Work', rootWork, '/Work']
    ])('%p syncs that notebook', async (name, notebook, path) => {
        const { answer, synced } = await ask(name)
        expect(answer).toBe(`Synced "${path}": 12 pages`)
        expect(synced).toEqual([notebook])
    })

    test('several matches: lists each full path and syncs nothing', async () => {
        const { answer, synced } = await ask('Work')
        expect(answer).toBe(
            'Error: 2 notebooks match "Work"; nothing was synced. Use the full path: "/Work", "Folder/Work".'
        )
        expect(synced).toEqual([])
    })

    test('every path in that list works as input', async () => {
        const notebooks = [...library, listedNotebook('Folder/Work', 'Other')]
        for (const name of ['Work', 'Folder/Work']) {
            const paths = quotedAfter((await ask(name, notebooks)).answer, 'Use the full path: ')
            expect(paths).toHaveLength(2)
            for (const path of paths) {
                const { answer, synced } = await ask(path, notebooks)
                expect(answer).toStartWith('Synced ')
                expect(synced).toHaveLength(1)
            }
        }
    })

    test('two notebooks with the same full path: says that no name can tell them apart', async () => {
        const twins = [
            listedNotebook('Work', 'Folder', 'one'),
            listedNotebook('Work', 'Folder', 'two')
        ]
        for (const name of ['Work', 'Folder/Work', '/Folder/Work']) {
            const { answer, synced } = await ask(name, twins)
            expect(answer).toStartWith(`Error: 2 notebooks match "${name}"; nothing was synced. `)
            expect(answer).toContain('2 notebooks have the full path "/Folder/Work"')
            expect(answer).toContain('no name can tell them apart')
            expect(answer).not.toContain('Use the full path')
            expect(synced).toEqual([])
        }
    })

    test('the same full path twice beside another match: only the usable path is offered', async () => {
        const { answer, synced } = await ask('Work', [
            rootWork,
            listedNotebook('Work', 'Folder', 'one'),
            listedNotebook('Work', 'Folder', 'two')
        ])
        expect(answer).toStartWith('Error: 3 notebooks match "Work"; nothing was synced. ')
        expect(quotedAfter(answer, 'Use the full path: ')).toEqual(['/Work'])
        expect(answer).toContain('2 notebooks have the full path "/Folder/Work"')
        expect(synced).toEqual([])
    })

    test('no match: names the notebooks that look like it, and syncs none', async () => {
        const { answer, synced } = await ask('my jurnal')
        expect(answer).toBe(
            'Error: No notebook is called "my jurnal"; the name must match exactly. Did you mean: "Folder/My journal"?'
        )
        expect(synced).toEqual([])
    })

    test('no match and nothing like it: no suggestion', async () => {
        const { answer, synced } = await ask('Quarterly planning')
        expect(answer).toBe(
            'Error: No notebook is called "Quarterly planning"; the name must match exactly.'
        )
        expect(synced).toEqual([])
    })

    test.each(['my journal', 'MY JOURNAL', 'My journal ', ' My journal'])(
        '%p differs only in case or spaces: a suggestion, not a match',
        async (name) => {
            const { answer, synced } = await ask(name)
            expect(answer).toEndWith('Did you mean: "Folder/My journal"?')
            expect(synced).toEqual([])
        }
    )

    test('a suggestion at the root has the slash that makes it work as input', async () => {
        const { answer } = await ask('Wrok')
        expect(answer).toEndWith('Did you mean: "/Work", "Folder/Work"?')
    })
})

describe('an entry in the cloud without a name', () => {
    const unnamed = listedNotebook('', '', 'unnamed')
    Reflect.deleteProperty(unnamed, 'visibleName')

    test('does not stop the sync of another notebook, or the help for its name', async () => {
        const { answer, synced } = await ask('Folder/Work', [unnamed, ...library])
        expect(answer).toBe('Synced "Folder/Work": 12 pages')
        expect(synced).toEqual([folderWork])

        expect((await ask('Work', [unnamed, ...library])).answer).toStartWith(
            'Error: 2 notebooks match "Work"; nothing was synced. '
        )
        expect((await ask('Wrok', [unnamed, ...library])).answer).toEndWith(
            'Did you mean: "/Work", "Folder/Work"?'
        )
    })

    test('alone, is no match', async () => {
        expect((await ask('Work', [unnamed])).answer).toBe(
            'Error: No notebook is called "Work"; the name must match exactly.'
        )
    })
})

describe('a missing name', () => {
    test.each([[{}], [{ name: '' }], [{ name: '  ' }], [{ name: 'true' }]])(
        '%p shows the usage, without asking the cloud',
        async (params) => {
            const fake = fakeSyncHost({ notebooks: [...library, listedNotebook('true')] })
            const answer = await syncNotebookFromCli(fake.host, params)
            expect(answer).toStartWith('Error: The name of the notebook is missing')
            expect(answer).toEndWith(USAGE)
            expect(fake.listings()).toBe(0)
            expect(fake.synced).toEqual([])
        }
    )

    test('a notebook that is called "true" can be synced by its full path', async () => {
        const called = listedNotebook('true')
        const { answer } = await ask('true', [called])
        expect(answer).toContain('name="/true"')

        const { synced } = await ask('/true', [called])
        expect(synced).toEqual([called])
    })
})

describe('the outcome', () => {
    test('one page', async () => {
        const { answer } = await ask('/Work', library, syncsPages(1))
        expect(answer).toBe('Synced "/Work": 1 page')
    })

    test('a notebook without a page to render', async () => {
        const { answer } = await ask('/Work', library, syncsPages(0))
        expect(answer).toBe('Synced "/Work": 0 pages')
    })

    test('pages that failed to render are counted', async () => {
        const { answer } = await ask('/Work', library, syncsPages(12, 2))
        expect(answer).toBe('Synced "/Work": 10 of 12 pages; 2 pages failed to render')
        const one = await ask('/Work', library, syncsPages(2, 1))
        expect(one.answer).toBe('Synced "/Work": 1 of 2 pages; 1 page failed to render')
    })

    test.each([
        [3, 'none of its 3 pages could be rendered'],
        [1, 'its only page with content could not be rendered']
    ])('no page rendered and no file written is an error: %p', async (count, reason) => {
        const { answer } = await ask('/Work', library, syncsPages(count, count))
        expect(answer).toBe(`Error: Could not sync "/Work": ${reason}`)
    })

    test('no page rendered, but another file was written: synced, with a warning', async () => {
        const { answer } = await ask(
            '/Work',
            library,
            syncsPages(3, 3, ['only the original'], true)
        )
        expect(answer).toBe(
            'Synced "/Work": 0 of 3 pages; 3 pages failed to render. Warning: only the original'
        )
    })

    test.each([
        [0, '2 pages could not be read, so they are missing'],
        [0, 'the reMarkable cloud did not have the original PDF'],
        [3, 'failed to build the PDF']
    ])('a failure that left no file is an error: %p %p', async (count, reason) => {
        const lost = await ask('/Work', library, losesContent(count, [reason], false))
        expect(lost.answer).toBe(
            `Error: Could not sync "/Work": no file was written. Warning: ${reason}`
        )
        const partly = await ask('/Work', library, losesContent(3, [reason], true))
        expect(partly.answer).toBe(`Synced "/Work": 3 pages. Warning: ${reason}`)
    })

    test('no file because of the settings is no error', async () => {
        const { answer } = await ask('/Work', library, syncsPages(3, 0, ['both are off'], false))
        expect(answer).toBe('Synced "/Work": 3 pages. Warning: both are off')
    })

    test('an error keeps what else is missing', async () => {
        const { answer } = await ask(
            '/Work',
            library,
            syncsPages(2, 2, ['1 page could not be read'])
        )
        expect(answer).toBe(
            'Error: Could not sync "/Work": none of its 2 pages could be rendered. Warning: 1 page could not be read'
        )
    })

    test('an expected PDF that was not written is in the answer', async () => {
        // The notice in Obsidian says it too, but a script does not see that.
        const { answer } = await ask(
            '/Work',
            library,
            syncsPages(2, 0, ['the source PDF is too large to annotate (over 80 MB)'])
        )
        expect(answer).toBe(
            'Synced "/Work": 2 pages. Warning: the source PDF is too large to annotate (over 80 MB)'
        )
    })

    test('failed pages and warnings are all in the answer', async () => {
        const { answer } = await ask('/Work', library, syncsPages(12, 2, ['first', 'second']))
        expect(answer).toBe(
            'Synced "/Work": 10 of 12 pages; 2 pages failed to render. Warning: first. Warning: second'
        )
    })

    test('a sync that fails gives its reason', async () => {
        const { answer } = await ask('/Work', library, syncFails('Download failed'))
        expect(answer).toBe('Error: Could not sync "/Work": Download failed')
    })

    test('waits for the end of the sync', async () => {
        let finish = (): void => {}
        const gate = new Promise<void>((resolve) => {
            finish = resolve
        })
        let answered = false
        const { host } = fakeSyncHost({
            notebooks: library,
            sync: async (onProgress) => {
                await gate
                return syncsPages(2)(onProgress)
            }
        })
        const pending = syncNotebookFromCli(host, { name: '/Work' }).then((answer) => {
            answered = true
            return answer
        })
        await new Promise((resolve) => window.setTimeout(resolve, 0))
        expect(answered).toBe(false)
        finish()
        expect(await pending).toBe('Synced "/Work": 2 pages')
    })
})

describe('when there is nothing to choose from', () => {
    test('not connected', async () => {
        const fake = fakeSyncHost({ connected: false, notebooks: library })
        expect(await syncNotebookFromCli(fake.host, { name: 'Work' })).toBe(
            'Error: Not connected to reMarkable cloud'
        )
        expect(fake.listings()).toBe(0)
    })

    test('a listing with an error', async () => {
        const fake = fakeSyncHost({
            listing: () => Promise.resolve({ ...failedListing('The cloud is down') })
        })
        expect(await syncNotebookFromCli(fake.host, { name: 'Work' })).toBe(
            'Error: Could not list notebooks: The cloud is down'
        )
    })

    test('a partial listing, even when it holds the notebook', async () => {
        const fake = fakeSyncHost({
            listing: () =>
                Promise.resolve({
                    notebooks: library,
                    complete: false,
                    error: '1 item(s) could not be read',
                    unreadableIds: ['x']
                })
        })
        expect(await syncNotebookFromCli(fake.host, { name: '/Work' })).toStartWith(
            'Error: Could not list notebooks: '
        )
        expect(fake.synced).toEqual([])
    })

    test('no notebook', async () => {
        const { answer } = await ask('Work', [])
        expect(answer).toBe('Error: No notebooks found')
    })
})

describe('the answer is always one safe line', () => {
    const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZXZpY2UifQ.c2lnbmF0dXJl'

    test.each([
        ['the listing', { listing: () => Promise.reject(new Error(`boom ${TOKEN}`)) }],
        ['the sync', { notebooks: library, sync: () => Promise.reject(new Error(`boom ${TOKEN}`)) }]
    ])('an unexpected exception in %s is logged, not repeated', async (_where, options) => {
        const { host } = fakeSyncHost(options)
        const answer = await syncNotebookFromCli(host, { name: '/Work' })
        expect(answer).toBe(
            'Error: The sync stopped unexpectedly; the developer console of Obsidian has the details'
        )
        expect(errorSpy).toHaveBeenCalledTimes(1)
    })

    test.each([
        [`Bad answer: ${TOKEN}`, 'Bad answer: [hidden]'],
        [
            `Unexpected token, "${TOKEN.slice(0, 20)}"... is not valid JSON`,
            'Unexpected token, "[hidden]"... is not valid JSON'
        ],
        ['Refused: Authorization: Bearer abc123.secret', 'Refused: Authorization: Bearer [hidden]']
    ])('a reason never carries a credential: %p', async (reason, safe) => {
        const fromSync = await ask('/Work', library, syncFails(reason))
        const fromListing = await syncNotebookFromCli(
            fakeSyncHost({ listing: () => Promise.resolve(failedListing(reason)) }).host,
            { name: '/Work' }
        )
        expect(fromSync.answer).toBe(`Error: Could not sync "/Work": ${safe}`)
        expect(fromListing).toBe(`Error: Could not list notebooks: ${safe}`)
    })

    test.each([
        'https://cloud.example.com',
        'https://cloud.example.com:3000/sync/v3/root?one=two&three=four#five',
        'https://one:two@cloud.example.com/sync',
        'https://one:two@three@cloud.example.com/sync',
        'https://one:two/three@cloud.example.com/sync',
        'https://one:two?three#four@cloud.example.com/sync',
        `https://one:"two"'three'@cloud.example.com/sync`,
        `https://one:two"three'four@cloud.example.com/sync`,
        'https://one:(two)[three]{four}<five>@cloud.example.com/sync',
        'https://one:two)]}>three@cloud.example.com/sync',
        'https://cloud.example.com/sync(one)',
        'https://cloud.example.com/sync?one="two"',
        'http://[::1]',
        'http://one:two@[::1]:3000/sync',
        'HTTPS://CLOUD.EXAMPLE.COM/SYNC',
        'https:one:two@cloud.example.com',
        `https://cloud.example.com/sync?one=${TOKEN}`
    ])('an address is left out as a whole, the sentence stays: %p', async (address) => {
        const sentences: [string, string][] = [
            [`Refused by ${address}`, 'Refused by [address]'],
            [`${address} refused it, try again`, '[address] refused it, try again'],
            [`Cannot reach ${address}: timed out.`, 'Cannot reach [address]: timed out.'],
            [`Refused by ${address}. Try again`, 'Refused by [address]. Try again'],
            [`Moved from ${address} to ${address}, stop`, 'Moved from [address] to [address], stop']
        ]
        for (const [reason, safe] of sentences) {
            const { answer } = await ask('/Work', library, syncFails(reason))
            expect(answer).toBe(`Error: Could not sync "/Work": ${safe}`)
        }
        const listing = failedListing(`Refused by ${address}`)
        const { host } = fakeSyncHost({ listing: () => Promise.resolve(listing) })
        expect(await syncNotebookFromCli(host, { name: '/Work' })).toBe(
            'Error: Could not list notebooks: Refused by [address]'
        )
    })

    test.each([
        ['Refused ("https://cloud.example.com/sync").', 'Refused ("[address]").'],
        ["Refused: 'https://cloud.example.com/sync', stop", "Refused: '[address]', stop"],
        ['Refused [https://cloud.example.com/sync] twice', 'Refused [[address]] twice'],
        ['See <https://cloud.example.com/sync>!', 'See <[address]>!'],
        ['Only http: or https: is possible', 'Only http: or https: is possible']
    ])('quotes and brackets around an address stay: %p', async (reason, safe) => {
        const { answer } = await ask('/Work', library, syncFails(reason))
        expect(answer).toBe(`Error: Could not sync "/Work": ${safe}`)
    })

    test('an ordinary reason stays as it is', async () => {
        const reason = 'Cannot write reMarkable/Work.pdf: a folder already occupies that path'
        const { answer } = await ask('/Work', library, syncFails(reason))
        expect(answer).toBe(`Error: Could not sync "/Work": ${reason}`)
    })

    test('a reason with several lines gives one line', async () => {
        const { answer } = await ask('/Work', library, syncFails('First\r\n  second\nthird'))
        expect(answer).toBe('Error: Could not sync "/Work": First second third')
    })
})
