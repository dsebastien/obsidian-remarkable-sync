import { describe, expect, test } from 'bun:test'
import { TFile } from 'obsidian'
import type { PageTemplate } from '../../domain/page-template'
import { DEFAULT_SETTINGS } from '../../types/plugin-settings.intf'
import type { PluginSettings } from '../../types/plugin-settings.intf'
import type { DownloadFailure } from '../cloud/remarkable-cloud.service'
import { createTemplateService } from './template.service'
import type { TemplateService, TemplateServiceHost } from './template.service'

const ID = '1edba34f-07da-4b0e-98ad-0ca4eedb2b31'
const LINES = JSON.stringify({ items: [{ type: 'path', data: ['M', 0, 0, 'L', 10, 0] }] })

const named = (name: string): PageTemplate => ({ name, page: { width: 1404, height: 1872 } })

interface Harness {
    service: TemplateService
    downloads: string[]
    reads: string[]
    decoded: string[]
    closed: () => number
}

function createHarness(options: {
    settings?: Partial<PluginSettings>
    /** File name to contents, all in the folder `Templates` */
    files?: Record<string, string>
    cloud?: Record<string, string | DownloadFailure>
}): Harness {
    const downloads: string[] = []
    const reads: string[] = []
    const decoded: string[] = []
    let closed = 0
    const children = Object.keys(options.files ?? {}).map((name) => {
        const dot = name.lastIndexOf('.')
        return Object.assign(new TFile(), {
            name,
            basename: name.slice(0, dot),
            extension: name.slice(dot + 1)
        })
    })
    const host = {
        settings: {
            ...DEFAULT_SETTINGS,
            renderTemplates: true,
            templateFolder: 'Templates',
            ...options.settings
        },
        cloudService: {
            downloadTemplate: (id: string): Promise<string | DownloadFailure> => {
                downloads.push(id)
                return Promise.resolve(options.cloud?.[id] ?? { error: 'gone' })
            }
        },
        app: {
            vault: {
                getFolderByPath: (path: string) => ('Templates' === path ? { children } : null),
                readBinary: (file: TFile): Promise<ArrayBuffer> => {
                    reads.push(file.name)
                    return Promise.resolve(
                        new TextEncoder().encode(options.files?.[file.name]).buffer
                    )
                }
            }
        }
    } as unknown as TemplateServiceHost
    const service = createTemplateService(host, (_data, extension) => {
        decoded.push(extension)
        const image = { close: () => closed++ } as unknown as CanvasImageSource
        return Promise.resolve({ image, width: 1404, height: 1872 })
    })
    return { service, downloads, reads, decoded, closed: () => closed }
}

describe('template service', () => {
    test('off by default: no backgrounds, and nothing is looked up', () => {
        expect(DEFAULT_SETTINGS.renderTemplates).toBe(false)
        const { service } = createHarness({ settings: { renderTemplates: false } })
        expect(service.forDocument()).toBeNull()
    })

    test('a template of the cloud is downloaded by its id, without a folder', async () => {
        const { service, downloads, reads } = createHarness({
            settings: { templateFolder: '' },
            cloud: { [ID]: LINES }
        })
        const templates = service.forDocument()!
        expect(await templates.load(named(`${ID}:p`))).toMatchObject({
            template: { kind: 'vector' }
        })
        expect(downloads).toEqual([ID])
        expect(reads).toEqual([])
        expect(templates.problems()).toEqual([])
    })

    test('a template of the device comes from the folder, never from the cloud', async () => {
        const { service, downloads } = createHarness({
            files: { 'P Lines medium.template': LINES, 'P Lines small.template': LINES }
        })
        const loaded = await service.forDocument()!.load(named('P Lines medium'))
        expect(loaded?.template).toMatchObject({ kind: 'vector', name: 'P Lines medium' })
        expect(downloads).toEqual([])
    })

    test('.template wins over .svg, and .svg over .png', async () => {
        const all = { 'A.png': '', 'A.svg': '', 'A.template': LINES, 'B.PNG': '', 'B.svg': '' }
        const { service, reads, decoded } = createHarness({ files: all })
        const templates = service.forDocument()!
        expect((await templates.load(named('A')))?.template.kind).toBe('vector')
        expect((await templates.load(named('B')))?.template.kind).toBe('image')
        expect(reads).toEqual(['A.template', 'B.svg'])
        expect(decoded).toEqual(['svg'])
    })

    test('an accent matches in both of its encodings', async () => {
        const { service } = createHarness({
            files: { [`${'Journée'.normalize('NFD')}.template`]: LINES }
        })
        expect(await service.forDocument()!.load(named('Journée'.normalize('NFC')))).not.toBeNull()
    })

    test('a name that looks like a path finds nothing outside the folder', async () => {
        const { service, reads } = createHarness({ files: { 'secret.template': LINES } })
        const templates = service.forDocument()!
        expect(await templates.load(named('../Templates/secret'))).toBeNull()
        expect(reads).toEqual([])
    })

    test('a template is read once for all the pages of a document', async () => {
        const { service, reads } = createHarness({ files: { 'A.template': LINES } })
        const templates = service.forDocument()!
        await Promise.all([templates.load(named('A')), templates.load(named('A'))])
        await templates.load(named('A'))
        expect(reads).toEqual(['A.template'])
    })

    test('images are released with the document', async () => {
        const { service, closed } = createHarness({ files: { 'A.png': '', 'B.template': LINES } })
        const templates = service.forDocument()!
        await templates.load(named('A'))
        await templates.load(named('B'))
        templates.dispose()
        await Promise.resolve()
        expect(closed()).toBe(1)
    })

    describe('what is missing is said, and never thrown', () => {
        const problemWith = async (
            name: string,
            options: Parameters<typeof createHarness>[0]
        ): Promise<string> => {
            const templates = createHarness(options).service.forDocument()!
            expect(await templates.load(named(name))).toBeNull()
            expect(templates.problems()).toHaveLength(1)
            return templates.problems()[0]!.message
        }

        test('no folder is set', async () => {
            const message = await problemWith('P Grid', { settings: { templateFolder: '' } })
            expect(message).toContain('the template "P Grid"')
            expect(message).toContain('only on the device')
            expect(message).toContain('"Template folder"')
        })

        test('the folder has no such file, or does not exist', async () => {
            expect(await problemWith('P Grid', { files: { 'P Grid.txt': '' } })).toContain(
                'the template "P Grid" were saved without it: the folder "Templates" has no file'
            )
            expect(
                await problemWith('P Grid', { settings: { templateFolder: 'Elsewhere' } })
            ).toContain('"Elsewhere" has no file')
        })

        test('the cloud does not give it', async () => {
            expect(
                await problemWith(`${ID}:p`, { cloud: { [ID]: { error: 'rate limited' } } })
            ).toContain(`the cloud template ${ID} were saved without it: rate limited`)
        })

        test('the file is no template, or draws nothing', async () => {
            expect(await problemWith('A', { files: { 'A.template': 'junk' } })).toContain('JSON')
            const odd = JSON.stringify({ items: [{ type: 'hologram' }] })
            expect(await problemWith('A', { files: { 'A.template': odd } })).toContain('hologram')
        })
    })

    test('one that turns out on a page that it cannot be drawn is a problem too, once', async () => {
        const { service } = createHarness({ files: { 'A.template': LINES } })
        const templates = service.forDocument()!
        const background = await templates.load(named('A'))
        background?.onFailure(new Error('too many shapes'))
        background?.onFailure(new Error('too many shapes'))
        expect(templates.problems()).toEqual([
            {
                message: 'pages on the template "A" were saved without it: too many shapes',
                isNew: true
            }
        ])
    })

    test('a template that is empty on purpose is no problem', async () => {
        const { service } = createHarness({ files: { 'A.template': '{"items":[]}' } })
        const templates = service.forDocument()!
        expect(await templates.load(named('A'))).not.toBeNull()
        expect(templates.problems()).toEqual([])
    })

    test('a problem is new once a session, and listed for every document', async () => {
        const { service } = createHarness({})
        const seen: boolean[] = []
        for (let i = 0; i < 2; i++) {
            const templates = service.forDocument()!
            await templates.load(named('A'))
            await templates.load(named('A'))
            seen.push(...templates.problems().map((problem) => problem.isNew))
        }
        expect(seen).toEqual([true, false])
    })
})
