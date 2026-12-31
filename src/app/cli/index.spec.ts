import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Platform } from 'obsidian'
import type { CliFlags, CliHandler } from 'obsidian'
import manifest from '../../../manifest.json'
import { fakeSyncHost, listedNotebook } from '../services/sync/fixtures/fake-sync-host'
import type { CliHost } from '.'
import { registerCliCommands } from '.'

interface Registered {
    command: string
    description: string
    flags: CliFlags | null
    handler: CliHandler
}

const registered: Registered[] = []

function cliHost(registerCliHandler?: CliHost['registerCliHandler']): CliHost {
    return {
        ...fakeSyncHost({ notebooks: [listedNotebook('Work')] }).host,
        registerCliHandler:
            registerCliHandler ??
            ((command, description, flags, handler): void => {
                registered.push({ command, description, flags, handler })
            })
    }
}

const warnSpy = spyOn(console, 'warn')
const debugSpy = spyOn(console, 'debug')

beforeEach(() => {
    registered.length = 0
    Platform.isDesktopApp = true
    warnSpy.mockReset()
    warnSpy.mockImplementation(() => {})
    debugSpy.mockReset()
    debugSpy.mockImplementation(() => {})
})

afterEach(() => {
    Platform.isDesktopApp = false
    warnSpy.mockReset()
    debugSpy.mockReset()
})

describe('registerCliCommands', () => {
    test('registers sync-notebook under the plugin id, with one required flag', () => {
        registerCliCommands(cliHost())

        expect(registered).toHaveLength(1)
        expect(registered[0]!.command).toBe(`${manifest.id}:sync-notebook`)
        expect(Object.keys(registered[0]!.flags ?? {})).toEqual(['name'])
        expect(registered[0]!.flags?.['name']).toMatchObject({
            value: '<name or full path>',
            required: true
        })
    })

    test('the registered handler syncs the notebook', async () => {
        registerCliCommands(cliHost())
        expect(await registered[0]!.handler({ name: 'Work' })).toBe('Synced "/Work": 1 page')
    })

    test('registers nothing on mobile', () => {
        Platform.isDesktopApp = false
        registerCliCommands(cliHost())
        expect(registered).toEqual([])
        expect(warnSpy).not.toHaveBeenCalled()
    })

    test('a command that is registered already is logged, not thrown', () => {
        registerCliCommands(
            cliHost(() => {
                throw new Error('Command already registered')
            })
        )
        expect(warnSpy).toHaveBeenCalledTimes(1)
    })

    test('a missing API is logged, not thrown', () => {
        const host = cliHost()
        Reflect.deleteProperty(host, 'registerCliHandler')
        registerCliCommands(host)
        expect(registered).toEqual([])
        expect(warnSpy).toHaveBeenCalledTimes(1)
    })
})
