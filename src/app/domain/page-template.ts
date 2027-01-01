import type { RemarkableDocumentContent } from './remarkable-types'
import { deviceScreenFor } from './device-screen'

/** A page rectangle in `.rm` units, which are also the units of a template. */
export interface PageSize {
    readonly width: number
    readonly height: number
}

/** The background a page was created with. */
export interface PageTemplate {
    /** What the document calls it, see {@link parseTemplateReference} */
    readonly name: string
    /** The sheet the template was laid out for, already turned for landscape */
    readonly page: PageSize
}

/**
 * How a page names its template. There are two kinds, and they live in
 * different places:
 *
 * - `cloud`: a template from reMarkable Methods, or a custom one installed the
 *   same way. It is an entry of the cloud of its own (type `TemplateType`), so
 *   it can be downloaded. A page names it `<uuid>:<orientation>`.
 * - `device`: a template of the firmware. A page names its file, such as
 *   `P Lines medium`, and the file is on the device only.
 */
export type TemplateReference =
    | { readonly kind: 'cloud'; readonly id: string }
    | { readonly kind: 'device'; readonly name: string }

const CLOUD_TEMPLATE = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?::\w*)?$/i

export function parseTemplateReference(name: string): TemplateReference {
    const id = CLOUD_TEMPLATE.exec(name)?.[1]
    return id ? { kind: 'cloud', id: id.toLowerCase() } : { kind: 'device', name }
}

/** The template name of a page without one, as the device writes it. */
const NO_TEMPLATE = 'Blank'

/**
 * The template name of each page, by page id. Pages without one are absent.
 *
 * `.content` format 2 has it on the page entry. Format 1 has no page entries:
 * there, line `i` of the `.pagedata` file is the template of `pages[i]`.
 */
export function extractTemplateNames(
    content: Pick<RemarkableDocumentContent, 'cPages' | 'pages'> | null,
    pagedata: string | undefined
): Map<string, string> {
    const names = new Map<string, string>()
    const add = (pageId: string | undefined, name: unknown): void => {
        const trimmed = 'string' === typeof name ? name.trim() : ''
        if (pageId && '' !== trimmed && NO_TEMPLATE !== trimmed) {
            names.set(pageId, trimmed)
        }
    }

    const cPages = content?.cPages?.pages ?? []
    if (cPages.length > 0) {
        for (const page of cPages) add(page.id, page.template?.value)
        return names
    }

    const lines = pagedata?.split('\n') ?? []
    // Anything can be in the file, and a document without templates is fine.
    const pages: unknown = content?.pages
    if (Array.isArray(pages)) pages.forEach((pageId, i) => add(pageId as string, lines[i]))
    return names
}

/** Far more than any device has; above it the size is a misparse. */
const MAX_PAGE_SIDE = 5_000

function isPlausibleSize(size: PageSize | undefined): size is PageSize {
    return (
        undefined !== size &&
        size.width > 0 &&
        size.height > 0 &&
        size.width <= MAX_PAGE_SIDE &&
        size.height <= MAX_PAGE_SIDE
    )
}

/**
 * The sheet a page was created on.
 *
 * The page's own file is the authority. `.content` only records a zoom size,
 * and it is wrong for some devices: real Paper Pro notebooks say 1404x1872
 * there and 1620x2160 in the page file, and the export of the device uses the
 * second. It is the fallback for pages older than the field.
 *
 * In landscape the sheet is the same one on its side. Nothing is rotated: x
 * stays centred on 0 and y still starts at the top.
 */
export function pageSizeFor(
    paperSize: PageSize | undefined,
    content: Pick<
        RemarkableDocumentContent,
        'orientation' | 'customZoomPageWidth' | 'customZoomPageHeight'
    > | null
): PageSize {
    const screen = deviceScreenFor(content?.customZoomPageWidth, content?.customZoomPageHeight)
    const size = isPlausibleSize(paperSize)
        ? paperSize
        : { width: screen.widthPx, height: screen.heightPx }
    return 'landscape' === content?.orientation && size.height > size.width
        ? { width: size.height, height: size.width }
        : size
}
