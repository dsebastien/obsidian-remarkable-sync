import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'
import { Platform } from 'obsidian'
import type { App } from 'obsidian'
import manifest from '../../manifest.json'
import { RemarkableSyncPlugin } from './plugin'

/**
 * Loads the plugin on stubs of what Obsidian offers it. Shows that loading
 * goes on to its end, not what Obsidian does with the registrations.
 */

const consoleSpies = [spyOn(console, 'debug'), spyOn(console, 'warn'), spyOn(console, 'error')]

beforeEach(() => {
    Platform.isDesktopApp = true
    for (const spy of consoleSpies) {
        spy.mockReset()
        spy.mockImplementation(() => {})
    }
})

afterEach(() => {
    Platform.isDesktopApp = false
    for (const spy of consoleSpies) {
        spy.mockReset()
    }
})

async function load(registerCliHandler?: (command: string) => void): Promise<{
    commands: string[]
    settingTabs: number
}> {
    const app = Object.assign({} as App, { workspace: { onLayoutReady: (): void => {} } })
    const plugin = new RemarkableSyncPlugin(app, manifest)
    const addCommand = mock((_command: { id: string }) => {})
    const addSettingTab = mock(() => {})
    Object.assign(plugin, {
        app,
        manifest,
        loadData: () => Promise.resolve(null),
        saveData: () => Promise.resolve(),
        register: () => {},
        registerView: () => {},
        registerInterval: () => {},
        addRibbonIcon: () => {},
        addCommand,
        addSettingTab,
        ...(registerCliHandler ? { registerCliHandler } : {})
    })

    await plugin.onload()

    return {
        commands: addCommand.mock.calls.map(([command]) => command.id),
        settingTabs: addSettingTab.mock.calls.length
    }
}

describe('onload', () => {
    test('registers the command line beside the commands', async () => {
        const registered: string[] = []
        const { commands, settingTabs } = await load((command) => registered.push(command))

        expect(registered).toEqual(['remarkable-synchronizer:sync-notebook'])
        expect(commands).toContain('sync-notebook')
        expect(settingTabs).toBe(1)
    })

    test('goes on to the end when the command line is registered already', async () => {
        const { settingTabs } = await load(() => {
            throw new Error('Command already registered')
        })
        expect(settingTabs).toBe(1)
    })

    test('goes on to the end when Obsidian has no command line', async () => {
        const { commands, settingTabs } = await load()
        expect(commands).toContain('sync-notebook')
        expect(settingTabs).toBe(1)
    })
})
