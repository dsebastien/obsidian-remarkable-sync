/**
 * reMarkable cloud document metadata from .metadata files inside ZIPs
 */
export interface RemarkableDocumentMetadata {
    readonly deleted: boolean
    readonly lastModified: string
    readonly lastOpened: string
    readonly lastOpenedPage: number
    readonly metadatamodified: boolean
    readonly modified: boolean
    readonly parent: string
    readonly pinned: boolean
    readonly synced: boolean
    readonly type: 'DocumentType' | 'CollectionType'
    readonly version: number
    readonly visibleName: string
}

/**
 * A page entry inside cPages (reMarkable firmware 3.x+)
 */
export interface RemarkableCPage {
    readonly id: string
    readonly idx?: { readonly value: string }
    /**
     * Index of the page in the source file this page annotates. Present only
     * for source-backed documents, and absent on pages inserted on the device
     * (confirmed against real exports: a PDF with inserted pages shows `redir`
     * on the original pages and nothing on the inserted ones).
     */
    readonly redir?: { readonly value: number }
    /** The background of the page; see `parseTemplateReference` for its value. */
    readonly template?: { readonly value: string }
}

/**
 * The cPages structure used by reMarkable firmware 3.x+ for page ordering.
 * The idx.value fields use fractional indexing (lexicographic sort = display order).
 */
export interface RemarkableCPages {
    readonly pages?: readonly RemarkableCPage[]
}

/**
 * reMarkable .content file inside document ZIPs
 */
export interface RemarkableDocumentContent {
    readonly dpiScale: number
    /** `notebook`, `pdf` or `epub`; typed loosely since firmware may add more */
    readonly fileType: string
    readonly fontName: string
    readonly lastOpenedPage: number
    readonly lineHeight: number
    readonly margins: number
    readonly orientation: string
    readonly pageCount: number
    readonly pages: readonly string[]
    readonly cPages?: RemarkableCPages
    /**
     * `.content` format 1 only: the source page each entry of `pages` annotates,
     * by position. Format 2 carries the same mapping as `cPages[i].redir` and
     * drops this array. A negative value is a page with no source page.
     */
    readonly redirectionPageMap?: readonly number[]
    readonly textAlignment: string
    readonly textScale: number
    readonly customZoomCenterX?: number
    readonly customZoomCenterY?: number
    readonly customZoomPageHeight?: number
    readonly customZoomPageWidth?: number
    readonly customZoomScale?: number
}

/**
 * Entry from the reMarkable cloud document index
 */
export interface RemarkableCloudEntry {
    readonly id: string
    readonly hash: string
    readonly type: 'DocumentType' | 'CollectionType'
    readonly visibleName: string
    readonly parent: string
    readonly lastModified: string
    readonly version: number
}

/**
 * A folder in the reMarkable cloud hierarchy
 */
export interface RemarkableFolder {
    readonly id: string
    readonly visibleName: string
    readonly parent: string
    readonly children: readonly RemarkableCloudEntry[]
}
