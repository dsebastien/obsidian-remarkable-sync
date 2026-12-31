import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { describeListing, failedListing } from '../../domain/notebook'
import {
    fakeSyncHost,
    listedNotebook,
    losesContent,
    syncFails,
    syncsPages
} from './fixtures/fake-sync-host'
import { listSyncableNotebooks, syncSingleNotebook } from './single-notebook-sync'

const work = listedNotebook('Work', 'Folder')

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

describe('listSyncableNotebooks', () => {
    test('lists the notebooks, and announces the request before it starts', async () => {
        const fake = fakeSyncHost({ notebooks: [work] })
        const listingsAtAnnouncement: number[] = []
        const listed = await listSyncableNotebooks(fake.host, () =>
            listingsAtAnnouncement.push(fake.listings())
        )

        expect(listed).toEqual({ notebooks: [work] })
        expect(listingsAtAnnouncement).toEqual([0])
        expect(fake.listings()).toBe(1)
    })

    test('without a connection, neither announces nor asks the cloud', async () => {
        const fake = fakeSyncHost({ connected: false, notebooks: [work] })
        let announced = false
        const listed = await listSyncableNotebooks(fake.host, () => {
            announced = true
        })

        expect(listed).toEqual({ error: 'Not connected to reMarkable cloud' })
        expect(announced).toBe(false)
        expect(fake.listings()).toBe(0)
    })

    test('a listing that failed is an error, not an empty list', async () => {
        const { host } = fakeSyncHost({
            listing: () => Promise.resolve(failedListing('The cloud is down'))
        })
        expect(await listSyncableNotebooks(host)).toEqual({
            error: 'Could not list notebooks: The cloud is down'
        })
    })

    test('a partial listing is an error too, whatever it did list', async () => {
        const { host } = fakeSyncHost({
            listing: () => Promise.resolve(describeListing([work], 1, ['other']))
        })
        expect(await listSyncableNotebooks(host)).toEqual({
            error: 'Could not list notebooks: 1 item(s) could not be read from the reMarkable cloud'
        })
    })

    test('no notebook at all is an error', async () => {
        const { host } = fakeSyncHost({ notebooks: [] })
        expect(await listSyncableNotebooks(host)).toEqual({ error: 'No notebooks found' })
    })
})

describe('syncSingleNotebook', () => {
    test('reports the pages of a sync, and how many failed to render', async () => {
        const fake = fakeSyncHost({ sync: syncsPages(12, 2) })
        expect(await syncSingleNotebook(fake.host, work)).toEqual({
            totalPages: 12,
            failedPages: 2,
            wroteFiles: true,
            contentLost: false,
            warnings: []
        })
        expect(fake.synced).toEqual([work])
    })

    test('reports that no file was written', async () => {
        const { host } = fakeSyncHost({ sync: syncsPages(3, 3) })
        expect(await syncSingleNotebook(host, work)).toMatchObject({
            failedPages: 3,
            wroteFiles: false
        })
    })

    test('reports a file that the sync could not write', async () => {
        const { host } = fakeSyncHost({ sync: losesContent(3, ['failed to build the PDF'], true) })
        expect(await syncSingleNotebook(host, work)).toEqual({
            totalPages: 3,
            failedPages: 0,
            wroteFiles: true,
            contentLost: true,
            warnings: ['failed to build the PDF']
        })
    })

    test('reports why a sync failed', async () => {
        const { host } = fakeSyncHost({ sync: syncFails('Download failed') })
        expect(await syncSingleNotebook(host, work)).toEqual({ error: 'Download failed' })
    })

    test('a failure without a reason still is a failure', async () => {
        const { host } = fakeSyncHost({ sync: syncFails() })
        expect(await syncSingleNotebook(host, work)).toEqual({ error: 'Sync failed' })
    })

    test('a failure after the pages were written is a failure', async () => {
        // The pipeline reports "done" before it stores the sync state.
        const { host } = fakeSyncHost({
            sync: async (onProgress) => {
                await syncsPages(3)(onProgress)
                return syncFails('Could not write data.json')(onProgress)
            }
        })
        expect(await syncSingleNotebook(host, work)).toEqual({
            error: 'Could not write data.json'
        })
    })
})
