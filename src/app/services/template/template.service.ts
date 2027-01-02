import { TFile, arrayBufferToBase64, normalizePath } from 'obsidian'
import { parseTemplateReference } from '../../domain/page-template'
import type { PageSize, PageTemplate } from '../../domain/page-template'
import { imageAssetMediaType } from '../../../utils/image-utils'
import { log } from '../../../utils/log'
import type { RemarkableSyncPlugin } from '../../plugin'
import type { LoadedTemplate, PageBackground } from './template-painter'
import { layoutVectorTemplate, parseVectorTemplate } from './vector-template'

export type TemplateServiceHost = Pick<RemarkableSyncPlugin, 'settings' | 'cloudService' | 'app'>

/** Turns the bytes of an image into something a canvas can draw. */
export type ImageDecoder = (
    data: ArrayBuffer,
    extension: string
) => Promise<{ image: CanvasImageSource; width: number; height: number }>

/** A background that could not be drawn, in words for the user. */
export interface TemplateProblem {
    readonly message: string
    /** The first time this session, so that a notice is not repeated */
    readonly isNew: boolean
}

/** The templates of one document. Call `dispose` when its pages are rendered. */
export interface DocumentTemplates {
    /** The background of a page, or null for a white one. Never throws. */
    load(template: PageTemplate): Promise<PageBackground | null>
    /** Every template that is missing or could not be drawn, once each */
    problems(): TemplateProblem[]
    dispose(): void
}

export interface TemplateService {
    /** Null when the user did not ask for backgrounds. */
    forDocument(): DocumentTemplates | null
}

/** In order of preference: the format of the device first, then what scales. */
const FILE_EXTENSIONS = ['template', 'svg', 'png'] as const

export function createTemplateService(
    plugin: TemplateServiceHost,
    decodeImage: ImageDecoder = decodeTemplateImage
): TemplateService {
    const reported = new Set<string>()

    /**
     * Parse a template and lay it out once, so that one which draws nothing is
     * reported here, where the user is told, and not only in the log.
     */
    function toVectorTemplate(name: string, json: string, page: PageSize): LoadedTemplate {
        const template = parseVectorTemplate(json)
        const sheet = { left: 0, top: 0, right: page.width, bottom: page.height }
        const { shapes, skipped } = layoutVectorTemplate(template, page, sheet, () => 0)
        const problem = template.unsupported[0] ?? skipped[0]
        if (0 === shapes.length && undefined !== problem) {
            throw new Error(`it cannot be drawn (${problem})`)
        }
        return { kind: 'vector', name, template }
    }

    async function readCloudTemplate(id: string, page: PageSize): Promise<LoadedTemplate> {
        const outcome = await plugin.cloudService.downloadTemplate(id)
        if ('string' !== typeof outcome) {
            throw new Error(outcome.error)
        }
        return toVectorTemplate(id, outcome, page)
    }

    /**
     * Look the name up among the files of the folder. The name comes from the
     * document, so it is compared and never made into a path.
     */
    async function readFolderTemplate(name: string, page: PageSize): Promise<LoadedTemplate> {
        const { templateFolder } = plugin.settings
        if ('' === templateFolder) {
            throw new Error(
                'it is only on the device; copy its file into the vault and set "Template folder"'
            )
        }
        const folder = plugin.app.vault.getFolderByPath(normalizePath(templateFolder))
        const wanted = name.normalize('NFC')
        const files = (folder?.children ?? []).filter(
            (child): child is TFile =>
                child instanceof TFile && child.basename.normalize('NFC') === wanted
        )
        for (const extension of FILE_EXTENSIONS) {
            const file = files.find((f) => f.extension.toLowerCase() === extension)
            if (!file) continue
            const data = await plugin.app.vault.readBinary(file)
            if ('template' === extension) {
                return toVectorTemplate(name, new TextDecoder().decode(data), page)
            }
            const { image, width, height } = await decodeImage(data, extension)
            return { kind: 'image', name, image, size: { width, height } }
        }
        throw new Error(`the folder "${templateFolder}" has no file for it`)
    }

    return {
        forDocument(): DocumentTemplates | null {
            if (!plugin.settings.renderTemplates) return null

            const loaded = new Map<string, Promise<LoadedTemplate | null>>()
            const problems = new Map<string, TemplateProblem>()

            const fail = (name: string, error: unknown): void => {
                log(`No background for the template "${name}"`, 'warn', error)
                if (problems.has(name)) return
                const reason = error instanceof Error ? error.message : 'unknown error'
                problems.set(name, {
                    message: `pages on ${describe(name)} were saved without it: ${reason}`,
                    isNew: !reported.has(name)
                })
                reported.add(name)
            }

            const read = async ({ name, page }: PageTemplate): Promise<LoadedTemplate | null> => {
                const reference = parseTemplateReference(name)
                try {
                    return 'cloud' === reference.kind
                        ? await readCloudTemplate(reference.id, page)
                        : await readFolderTemplate(reference.name, page)
                } catch (error) {
                    fail(name, error)
                    return null
                }
            }

            return {
                async load(wanted): Promise<PageBackground | null> {
                    const { name } = wanted
                    const pending = loaded.get(name) ?? read(wanted)
                    loaded.set(name, pending)
                    const template = await pending
                    return template && { template, onFailure: (error) => fail(name, error) }
                },
                problems: () => [...problems.values()],
                dispose(): void {
                    for (const pending of loaded.values()) {
                        void pending.then((template) => {
                            if ('image' === template?.kind && 'close' in template.image) {
                                template.image.close()
                            }
                        })
                    }
                    loaded.clear()
                }
            }
        }
    }
}

function describe(name: string): string {
    const reference = parseTemplateReference(name)
    return 'cloud' === reference.kind
        ? `the cloud template ${reference.id}`
        : `the template "${reference.name}"`
}

/**
 * `createImageBitmap` refuses SVG, which only an image element can decode. A
 * `data:` address and an image element also mean that nothing in the file can
 * run or load anything.
 */
async function decodeTemplateImage(data: ArrayBuffer, extension: string): ReturnType<ImageDecoder> {
    if ('svg' !== extension) {
        const type = imageAssetMediaType(`template.${extension}`) ?? 'image/png'
        const image = await createImageBitmap(new Blob([data], { type }))
        return { image, width: image.width, height: image.height }
    }
    const image = new Image()
    image.src = `data:image/svg+xml;base64,${arrayBufferToBase64(data)}`
    await image.decode()
    assertReadable(image)
    return { image, width: image.naturalWidth, height: image.naturalHeight }
}

/**
 * Some webviews do not let a canvas be saved after certain SVG files were drawn
 * on it, such as one with embedded HTML. Find out here, where it costs the
 * background, and not on the page, where it would cost the handwriting.
 */
function assertReadable(image: HTMLImageElement): void {
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')
    ctx?.drawImage(image, 0, 0, 1, 1)
    ctx?.getImageData(0, 0, 1, 1)
}
