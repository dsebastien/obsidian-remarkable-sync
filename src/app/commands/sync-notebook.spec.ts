import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'
import * as obsidian from 'obsidian'
import type { App } from 'obsidian'
import type { NotebookSummary } from '../domain/notebook'
import { failedListing } from '../domain/notebook'
import {
    fakeSyncHost,
    listedNotebook,
    syncFails,
    syncsPages
} from '../services/sync/fixtures/fake-sync-host'
import type { FakeSyncHost } from '../services/sync/fixtures/fake-sync-host'
import { syncNotebook } from './sync-notebook'

const notices: string[] = []

void mock.module('obsidian', () => ({
    ...obsidian,
    Notice: class {
        constructor(message: string) {
            notices.push(message)
        }
    }
}))

/** The part of the picker that Obsidian itself drives. */
interface Picker {
    getItems(): NotebookSummary[]
    getItemText(item: NotebookSummary): string
    onChooseItem(item: NotebookSummary, event: unknown): void
}

const opened: Picker[] = []
const openSpy = spyOn(obsidian.FuzzySuggestModal.prototype, 'open')
const placeholderSpy = spyOn(obsidian.FuzzySuggestModal.prototype, 'setPlaceholder')
const debugSpy = spyOn(console, 'debug')
const errorSpy = spyOn(console, 'error')

beforeEach(() => {
    notices.length = 0
    opened.length = 0
    openSpy.mockReset()
    openSpy.mockImplementation(function (this: Picker) {
        opened.push(this)
    })
    placeholderSpy.mockClear()
    debugSpy.mockReset()
    debugSpy.mockImplementation(() => {})
    errorSpy.mockReset()
    errorSpy.mockImplementation(() => {})
})

afterEach(() => {
    debugSpy.mockReset()
    errorSpy.mockReset()
})

async function run(fake: FakeSyncHost): Promise<void> {
    await syncNotebook({ ...fake.host, app: {} as App })
}

/** Choose a notebook in the picker, and let the sync that this starts run to its end. */
async function pick(notebook: NotebookSummary): Promise<void> {
    opened[0]!.onChooseItem(notebook, null)
    await new Promise((resolve) => window.setTimeout(resolve, 0))
}

const work = listedNotebook('Work', 'Folder')
const journal = listedNotebook('My journal')

describe('the "Sync a notebook" command', () => {
    test('opens a picker with every listed notebook, by its path', async () => {
        const fake = fakeSyncHost({ notebooks: [work, journal] })
        await run(fake)

        expect(notices).toEqual(['Fetching notebook list...'])
        expect(opened).toHaveLength(1)
        expect(opened[0]!.getItems()).toEqual([work, journal])
        expect(opened[0]!.getItemText(work)).toBe('Folder/Work')
        expect(placeholderSpy.mock.calls).toEqual([['Select a notebook to sync...']])
        expect(fake.synced).toEqual([])
    })

    test('syncs the notebook that the user picks', async () => {
        const fake = fakeSyncHost({ notebooks: [work, journal], sync: syncsPages(3) })
        await run(fake)
        await pick(work)

        expect(fake.synced).toEqual([work])
        expect(notices).toEqual(['Fetching notebook list...', 'Syncing Work...'])
        expect(debugSpy.mock.calls.map((call) => String(call[0]))).toEqual([
            'Remarkable Synchronizer: Synced Work'
        ])
        expect(errorSpy).not.toHaveBeenCalled()
    })

    test('logs why a sync failed', async () => {
        const fake = fakeSyncHost({ notebooks: [work], sync: syncFails('Download failed') })
        await run(fake)
        await pick(work)

        expect(errorSpy.mock.calls.map((call) => String(call[0]))).toEqual([
            'Remarkable Synchronizer: Failed to sync Work: Download failed'
        ])
        expect(notices).toEqual(['Fetching notebook list...', 'Syncing Work...'])
    })

    test('says so when there is no connection, without asking the cloud', async () => {
        const fake = fakeSyncHost({ connected: false, notebooks: [work] })
        await run(fake)

        expect(notices).toEqual(['Not connected to reMarkable cloud'])
        expect(fake.listings()).toBe(0)
        expect(opened).toEqual([])
    })

    test('stops on a listing with an error', async () => {
        await run(
            fakeSyncHost({ listing: () => Promise.resolve(failedListing('The cloud is down')) })
        )

        expect(notices).toEqual([
            'Fetching notebook list...',
            'Could not list notebooks: The cloud is down'
        ])
        expect(opened).toEqual([])
    })

    test('says so when there is no notebook', async () => {
        await run(fakeSyncHost({ notebooks: [] }))

        expect(notices).toEqual(['Fetching notebook list...', 'No notebooks found'])
        expect(opened).toEqual([])
    })

    test('reports an unexpected exception instead of throwing', async () => {
        await run(fakeSyncHost({ listing: () => Promise.reject(new Error('boom')) }))

        expect(notices).toEqual(['Fetching notebook list...', 'Failed to fetch notebook list'])
        expect(errorSpy.mock.calls.map((call) => String(call[0]))).toEqual([
            'Remarkable Synchronizer: Failed to fetch notebooks for sync'
        ])
        expect(opened).toEqual([])
    })
})
