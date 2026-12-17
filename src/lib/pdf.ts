/**
 * A minimal PDF writer: one full-page picture per page, drawn beforehand on a canvas.
 * Drawing on a canvas lets the browser set the Chinese text with the app's own fonts, which a
 * PDF library would need megabytes of embedded font for. Pages are stored losslessly (Flate)
 * so text stays sharp; browsers without CompressionStream get high-quality JPEG instead.
 */

const enc = new TextEncoder()

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** a page's picture as a PDF image: its dictionary entries and bytes */
async function pageImage(c: HTMLCanvasElement): Promise<{ filter: string; bytes: Uint8Array }> {
  if (typeof CompressionStream === 'function') {
    try {
      const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
      const rgb = new Uint8Array(c.width * c.height * 3)
      for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
        rgb[j] = data[i]
        rgb[j + 1] = data[i + 1]
        rgb[j + 2] = data[i + 2]
      }
      return { filter: '/FlateDecode', bytes: await deflate(rgb) }
    } catch {
      /* fall through to JPEG */
    }
  }
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/jpeg', 0.95))
  return { filter: '/DCTDecode', bytes: new Uint8Array(await blob.arrayBuffer()) }
}

/** Pages of `widthPt` × `heightPt` points (A4 landscape is 842 × 595). */
export async function canvasesToPdf(pages: HTMLCanvasElement[], widthPt: number, heightPt: number, title: string): Promise<Blob> {
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let size = 0
  const put = (p: string | Uint8Array) => {
    const b = typeof p === 'string' ? enc.encode(p) : p
    parts.push(b)
    size += b.length
  }
  const obj = (id: number, body: string) => {
    offsets[id] = size
    put(`${id} 0 obj\n${body}\nendobj\n`)
  }

  put('%PDF-1.4\n%âãÏÓ\n')
  // 1 catalog, 2 page tree, 3 info, then three objects per page: page, contents, image
  const pageId = (i: number) => 4 + i * 3
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] /Count ${pages.length} >>`)
  // a title outside Latin-1 goes in as UTF-16BE hex
  const hex = Array.from(title)
    .map((ch) => {
      const code = ch.codePointAt(0)!
      const units = code > 0xffff ? [0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff)] : [code]
      return units.map((u) => u.toString(16).padStart(4, '0')).join('')
    })
    .join('')
  obj(3, `<< /Title <FEFF${hex}> /Producer (HOOPERALLY.) /Creator (HOOPERALLY.) >>`)

  for (let i = 0; i < pages.length; i++) {
    const c = pages[i]
    const img = await pageImage(c)
    const id = pageId(i)
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPt} ${heightPt}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`)
    const content = `q ${widthPt} 0 0 ${heightPt} 0 0 cm /Im0 Do Q`
    obj(id + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
    offsets[id + 2] = size
    put(`${id + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter ${img.filter} /Length ${img.bytes.length} >>\nstream\n`)
    put(img.bytes)
    put('\nendstream\nendobj\n')
  }

  const count = pageId(pages.length)
  const xref = size
  put(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let id = 1; id < count; id++) put(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
  put(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts as BlobPart[], { type: 'application/pdf' })
}
