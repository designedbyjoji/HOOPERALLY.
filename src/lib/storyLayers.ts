/**
 * 限動 in two layers, for Instagram's story editor: the backdrop (colour, faint courts, YOU. UP NEXT…)
 * as the story's background, and the card as a sticker people can move, resize and turn.
 * Each story is drawn on two canvases of the full story size: the backdrop, and the card alone on a
 * clear one. Put back together they are the one picture the browser and the share menu still get.
 */

export interface StoryLayers {
  background: Blob
  sticker: Blob
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** The layers of each story file, so the 限時動態 button can find them with just the file. */
const layersOf = new WeakMap<File, StoryLayers>()

export const storyLayers = (file: File): StoryLayers | undefined => layersOf.get(file)

/** A clear canvas of the same size, for the card. */
export function layerLike(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = canvas.width
  c.height = canvas.height
  return c
}

const png = (c: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'))

/**
 * The story as one file (backdrop with the card over it), its two layers kept alongside.
 * `cardBox`: the card's place on the story, shadow included; the sticker is cut to it.
 */
export async function finishStory(backdrop: HTMLCanvasElement, card: HTMLCanvasElement, cardBox: Box, name: string): Promise<File> {
  const whole = layerLike(backdrop)
  const w = whole.getContext('2d')!
  w.drawImage(backdrop, 0, 0)
  w.drawImage(card, 0, 0)

  const x = Math.max(0, Math.floor(cardBox.x))
  const y = Math.max(0, Math.floor(cardBox.y))
  const r = Math.min(card.width, Math.ceil(cardBox.x + cardBox.w))
  const b = Math.min(card.height, Math.ceil(cardBox.y + cardBox.h))
  const sticker = document.createElement('canvas')
  sticker.width = r - x
  sticker.height = b - y
  sticker.getContext('2d')!.drawImage(card, x, y, r - x, b - y, 0, 0, r - x, b - y)

  const [file, background, cut] = await Promise.all([png(whole), png(backdrop), png(sticker)])
  const out = new File([file], name, { type: 'image/png' })
  layersOf.set(out, { background, sticker: cut })
  return out
}
