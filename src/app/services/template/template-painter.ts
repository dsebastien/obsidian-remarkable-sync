import type { PageSize } from '../../domain/page-template'
import { TemplateError } from './template-expression'
import { layoutVectorTemplate } from './vector-template'
import type { TemplateShape, TemplateView, VectorTemplate } from './vector-template'
import { log } from '../../../utils/log'

/** A background ready to be drawn, from a `.template` file or from an image. */
export type LoadedTemplate =
    | { readonly kind: 'vector'; readonly name: string; readonly template: VectorTemplate }
    | {
          readonly kind: 'image'
          readonly name: string
          readonly image: CanvasImageSource
          readonly size: PageSize
      }

/** The background of a page, and where to say that it could not be drawn. */
export interface PageBackground {
    readonly template: LoadedTemplate
    readonly onFailure: (error: unknown) => void
}

/**
 * Draw a template under everything else on a page.
 *
 * The context must have its origin at the top left corner of the page. `view`
 * is what the canvas shows of that space. Throws, with nothing drawn, when the
 * template has nothing that can be drawn here.
 */
export function paintTemplate(
    ctx: OffscreenCanvasRenderingContext2D,
    loaded: LoadedTemplate,
    page: PageSize,
    view: TemplateView
): void {
    if ('image' === loaded.kind) {
        paintImage(ctx, loaded.image, loaded.size, page)
        return
    }

    const layout = layoutVectorTemplate(loaded.template, page, view, (text, font) => {
        ctx.font = font
        return ctx.measureText(text).width
    })
    const leftOut = [...loaded.template.unsupported, ...layout.skipped]
    if (leftOut.length > 0) {
        log(`Parts of the template "${loaded.name}" were left out`, 'warn', leftOut)
    }
    if (0 === layout.shapes.length && undefined !== leftOut[0]) {
        throw new TemplateError(leftOut[0])
    }

    ctx.save()
    // As in the device's own export.
    ctx.lineCap = 'square'
    ctx.lineJoin = 'bevel'
    try {
        for (const shape of layout.shapes) paintShape(ctx, shape)
    } finally {
        ctx.restore()
    }
}

function paintShape(ctx: OffscreenCanvasRenderingContext2D, shape: TemplateShape): void {
    if ('text' === shape.kind) {
        ctx.font = shape.font
        ctx.fillStyle = shape.color
        ctx.fillText(shape.text, shape.x, shape.y)
        return
    }

    ctx.beginPath()
    for (const command of shape.commands) {
        switch (command.op) {
            case 'M':
                ctx.moveTo(...command.points)
                break
            case 'L':
                ctx.lineTo(...command.points)
                break
            case 'C':
                ctx.bezierCurveTo(...command.points)
                break
            case 'Z':
                ctx.closePath()
        }
    }
    if (shape.fill) {
        ctx.fillStyle = shape.fill
        ctx.fill()
    }
    if (shape.stroke) {
        ctx.strokeStyle = shape.stroke.color
        ctx.lineWidth = shape.stroke.width
        ctx.stroke()
    }
}

/**
 * Draw an image template over the page, once: an image says nothing about how
 * to go on, and a planner repeated below itself would be wrong.
 *
 * Firmware with image templates kept the landscape ones on their side, with
 * the top of the page along the left edge, so they need a quarter turn.
 */
function paintImage(
    ctx: OffscreenCanvasRenderingContext2D,
    image: CanvasImageSource,
    size: PageSize,
    page: PageSize
): void {
    const onItsSide = page.width > page.height && size.height > size.width
    if (!onItsSide) {
        ctx.drawImage(image, 0, 0, page.width, page.height)
        return
    }
    ctx.save()
    try {
        ctx.translate(page.width, 0)
        ctx.rotate(Math.PI / 2)
        ctx.drawImage(image, 0, 0, page.height, page.width)
    } finally {
        // The ink is drawn next, and must not be turned with it.
        ctx.restore()
    }
}
