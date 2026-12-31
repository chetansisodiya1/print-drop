import { PDFDocument } from 'pdf-lib'
import { encode, decode, release, jpegWithin, type Job } from './files'
import { surface, finish, paper, archive, type Options } from './outputs'
import { bytes } from '../model'
async function open(file: File, signal: AbortSignal) {
  const data = new Uint8Array(await file.slice(0, 20).arrayBuffer())
  const head = new TextDecoder().decode(data)
  if (/ftyp(hei[cf]|mif1|heix)/.test(head)) {
    const { heicTo } = await import('heic-to/csp')
    file = new File([await heicTo({ blob: file, type: 'image/png' })], 'converted.png', {
      type: 'image/png',
    })
  } else if (!(
    (data[0] === 255 && data[1] === 216) ||
    head.slice(1, 4) === 'PNG' ||
    /^(GIF8|BM|RIFF....WEBP|....ftypavi[fs])/s.test(head)
  ))
    throw Error('Choose a supported photo format.')
  return decode(file, signal)
}
function place(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  crop = false,
) {
  const scale = (crop ? Math.max : Math.min)(w / img.width, h / img.height)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.drawImage(
    img,
    x + (w - img.width * scale) / 2,
    y + (h - img.height * scale) / 2,
    img.width * scale,
    img.height * scale,
  )
  ctx.restore()
}
async function sheets(id: string, files: File[], o: Options, j: Job) {
  const doc = await PDFDocument.create()
  const [w, h] = paper[o.paper || 'A4'],
    mm = 72 / 25.4
  const passport = id === 'passport',
    card = id === 'idSheet',
    single = id === 'imagesPdf'
  const width = passport ? +o.w * mm : card ? 85.6 * mm : single ? w - 36 : 174
  const height = passport ? +o.h * mm : card ? 54 * mm : single ? h - 36 : 187
  const cols = card ? 1 : Math.floor((w - 28) / (width + 8)),
    rows = card ? 2 : Math.floor((h - 28) / (height + 8))
  if (!cols || !rows) throw Error('Choose smaller dimensions.')
  const total = passport ? +o.copies : files.length
  let page = doc.addPage([w, h])
  for (let i = 0; i < files.length; i++) {
    const img = await open(files[i], j.signal)
    const ctx = surface(width * 4, height * 4)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    place(ctx, img, 0, 0, ctx.canvas.width, ctx.canvas.height, passport)
    const asset = await doc.embedJpg(
      await (await encode(ctx.canvas, 'image/jpeg', 0.96)).arrayBuffer(),
    )
    release(ctx.canvas)
    for (let n = i; n < (passport ? total : i + 1); n++) {
      if (n && n % (cols * rows) === 0) page = doc.addPage([w, h])
      const x = (w - cols * (width + 8)) / 2 + 4 + (n % cols) * (width + 8),
        y = h - 18 - height - (Math.floor(n / cols) % rows) * (height + 8)
      page.drawImage(asset, { x, y, width, height })
      if (passport || card) page.drawRectangle({ x, y, width, height, borderWidth: 0.3 })
    }
  }
  return finish(doc)
}
async function output(c: HTMLCanvasElement, o: Options, signal: AbortSignal) {
  const jpg = o.format === 'JPEG' || !!o.kb
  let blob: Blob
  if (o.kb) {
    blob = await jpegWithin(c, +o.kb * 1024, signal)
    if (blob.size > +o.kb * 1024)
      throw Error('Target too small. Resize the photo first or increase the KB limit.')
  } else if (o.format === 'WebP') {
    blob = await new Promise<Blob>((resolve, reject) =>
      c.toBlob(
        (b) =>
          b?.type === 'image/webp'
            ? resolve(b)
            : reject(Error('WebP export unavailable in this browser. Try PNG.')),
        'image/webp',
        0.94,
      ),
    )
  } else blob = await encode(c, jpg ? 'image/jpeg' : 'image/png', 0.94)
  release(c)
  return new File([blob], 'photo.' + (jpg ? 'jpg' : blob.type.slice(6)), { type: blob.type })
}
export async function photoAction(id: string, files: File[], o: Options, { signal, report }: Job) {
  if (['passport', 'idSheet', 'contact', 'imagesPdf'].includes(id))
    return sheets(id, files, o, { signal, report })
  if (id === 'join' || id === 'collage') {
    const grid = id === 'collage',
      cols = grid
        ? Math.ceil(Math.sqrt(files.length))
        : o.direction === 'Vertical'
          ? 1
          : files.length
    const rows = Math.ceil(files.length / cols),
      side = Math.min(1200, Math.floor(3950 / Math.max(rows, cols)))
    const ctx = surface(side * cols, side * rows)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    for (let i = 0; i < files.length; i++)
      place(
        ctx,
        await open(files[i], signal),
        (i % cols) * side,
        Math.floor(i / cols) * side,
        side,
        side,
        grid,
      )
    return output(ctx.canvas, o, signal)
  }
  const f = files[0],
    img = await open(f, signal),
    w = img.width,
    h = img.height
  if (id === 'readQr') {
    const { default: read } = await import('jsqr')
    const scale = Math.min(1, 1600 / Math.max(w, h)),
      ctx = surface(w * scale, h * scale)
    const { width, height } = ctx.canvas
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)
    const value = read(ctx.getImageData(0, 0, width, height).data, width, height)
    release(ctx.canvas)
    if (!value?.data)
      throw Error('No QR found. Try a clear, straight photo including the white border.')
    return value.data
  }
  if (id === 'info')
    return [
      f.type || f.name,
      bytes(f.size),
      w + ' × ' + h + ' px',
      ((w * 25.4) / +o.dpi).toFixed(1) + ' × ' + ((h * 25.4) / +o.dpi).toFixed(1) + ' mm',
    ].join('\n')
  if (id === 'tiles') {
    const parts: Record<string, Uint8Array> = {}
    if (w * h > 16000000) throw Error('Use an image up to 16 megapixels.')
    for (let y = 0; y < +o.rows; y++)
      for (let x = 0; x < +o.cols; x++) {
        signal.throwIfAborted()
        const left = Math.floor((x * w) / +o.cols),
          top = Math.floor((y * h) / +o.rows)
        const ctx = surface(
          Math.floor(((x + 1) * w) / +o.cols) - left,
          Math.floor(((y + 1) * h) / +o.rows) - top,
        )
        ctx.drawImage(img, -left, -top)
        parts['tile-' + (y + 1) + '-' + (x + 1) + '.png'] = new Uint8Array(
          await (await encode(ctx.canvas, 'image/png')).arrayBuffer(),
        )
        release(ctx.canvas)
      }
    return archive(parts)
  }
  const pad = +o.border || 0,
    scale = +o.scale || 1,
    angle = +o.direction || 0,
    swap = angle % 180 !== 0
  const factor = 1 - (+o.trim || 0) / 50,
    round = id === 'circle',
    side = Math.min(w, h)
  const ctx = surface(
    round ? side : (swap ? h : w) * factor * scale + 2 * pad,
    round ? side : (swap ? w : h) * factor * scale + 2 * pad,
  )
  const { canvas: c } = ctx,
    W = c.width,
    H = c.height
  if (pad || o.kb || o.format === 'JPEG') {
    ctx.fillStyle = o.color || 'white'
    ctx.fillRect(0, 0, W, H)
  }
  ctx.save()
  if (round || id === 'rounded') {
    ctx.beginPath()
    ctx.roundRect(0, 0, W, H, round ? side / 2 : side * 0.12)
    ctx.clip()
  }
  ctx.translate(W / 2, H / 2)
  ctx.rotate((angle * Math.PI) / 180)
  ctx.scale(
    o.direction === 'Mirror horizontally' ? -scale : scale,
    o.direction === 'Mirror vertically' ? -scale : scale,
  )
  if (id === 'pixel') {
    const small = surface(Math.max(1, w / 16), Math.max(1, h / 16))
    small.drawImage(img, 0, 0, small.canvas.width, small.canvas.height)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(small.canvas, -w / 2, -h / 2, w, h)
    release(small.canvas)
  } else ctx.drawImage(img, -w / 2, -h / 2)
  ctx.restore()
  if (['ink', 'transparent', 'bw', 'adjust', 'grayscale', 'negative'].includes(id)) {
    const pixels = ctx.getImageData(0, 0, W, H),
      d = pixels.data
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
      if (id === 'transparent' || id === 'ink') {
        if (gray >= +o.threshold) d[i + 3] = 0
        else if (id === 'ink') d[i] = d[i + 1] = d[i + 2] = 0
      } else
        for (let k = i; k < i + 3; k++)
          d[k] =
            id === 'adjust'
              ? ((((gray + ((d[k] - gray) * +o.saturation) / 100 - 128) * +o.contrast) / 100 +
                  128) *
                  +o.brightness) /
                100
              : id === 'negative'
                ? 255 - d[k]
                : id === 'bw'
                  ? gray >= +o.threshold
                    ? 255
                    : 0
                  : gray
    }
    ctx.putImageData(pixels, 0, 0)
  }
  if (id === 'mark' || id === 'label') {
    ctx.font = 'bold ' + Math.max(12, side * 0.08) + 'px sans-serif'
    ctx.textAlign = 'center'
    ctx.globalAlpha = id === 'mark' ? 0.45 : 1
    ctx.fillStyle = 'white'
    ctx.shadowColor = 'black'
    ctx.shadowBlur = 6
    ctx.shadowOffsetY = 2
    ctx.fillText(o.label, W / 2, id === 'mark' ? H / 2 : H * 0.92, W * 0.92)
  }
  return output(c, o, signal)
}
