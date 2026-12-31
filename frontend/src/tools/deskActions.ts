import { officeText } from './officeText'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { QRCodeCanvas } from 'qrcode.react'
import { PDFDocument } from 'pdf-lib'
import { archive, finish, surface, type Options } from './outputs'
import { encode, release, type Job } from './files'
import { bytes } from '../model'

async function printable(text: string, { signal }: Job) {
  if (text.length > 100000) throw Error('Use up to 100,000 characters.')
  const doc = await PDFDocument.create(),
    ctx = surface(1190, 1684)
  function reset() {
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 1190, 1684)
    ctx.fillStyle = 'black'
    ctx.font = '26px sans-serif'
  }
  reset()
  let y = 90
  async function page() {
    signal.throwIfAborted()
    if (doc.getPageCount() >= 60) throw Error('Split the text into smaller files.')
    const img = await doc.embedJpg(
      await (await encode(ctx.canvas, 'image/jpeg', 0.95)).arrayBuffer(),
    )
    doc.addPage([595, 842]).drawImage(img, { x: 0, y: 0, width: 595, height: 842 })
    reset()
    y = 90
  }
  try {
    for (const line of text.split(/\r?\n/)) {
      if (y > 1610) await page()
      let row = ''
      for (const ch of line) {
        if (ctx.measureText(row + ch).width > 1050) {
          ctx.fillText(row, 70, y)
          row = ''
          y += 40
          if (y > 1610) await page()
        }
        row += ch
      }
      ctx.fillText(row, 70, y)
      y += 40
    }
    await page()
    return finish(doc)
  } finally {
    release(ctx.canvas)
  }
}
async function code(id: string, text: string) {
  if (!text.trim()) throw Error('Enter a value.')
  if (id === 'barcode') {
    if (!/^[ -~]+$/.test(text))
      throw Error('Use English letters, numbers and standard punctuation.')
    const canvas = document.createElement('canvas')
    const { default: barcode } = await import('jsbarcode')
    barcode(canvas, text, { format: 'CODE128', margin: 28, height: 130 })
    return new File([await encode(canvas, 'image/png')], 'barcode.png', { type: 'image/png' })
  }
  const div = document.createElement('div'),
    root = createRoot(div)
  try {
    flushSync(() =>
      root.render(
        createElement(QRCodeCanvas, { value: text, size: 1200, level: 'M', marginSize: 4 }),
      ),
    )
    const c = div.querySelector('canvas')
    if (!c) throw Error('Could not generate this QR.')
    return new File([await encode(c, 'image/png')], 'qr.png', { type: 'image/png' })
  } finally {
    root.unmount()
  }
}
export async function deskAction(id: string, files: File[], o: Options, job: Job) {
  const f = files[0]
  switch (id) {
    case 'qr':
    case 'barcode':
      return code(id, o.text)
    case 'dpi':
      return [+o.w, +o.h].map((v) => ((25.4 * v) / +o.dpi).toFixed(2)).join(' × ') + ' mm'
    case 'gst': {
      const base = o.method === 'Includes GST' ? +o.amount / (1 + +o.rate / 100) : +o.amount
      const total = Math.round(base * (100 + +o.rate)),
        net = Math.round(base * 100)
      return (
        'Base ₹' +
        (net / 100).toFixed(2) +
        '\nGST ₹' +
        ((total - net) / 100).toFixed(2) +
        '\nTotal ₹' +
        (total / 100).toFixed(2)
      )
    }
    case 'age':
    case 'days': {
      const a = new Date(o.from),
        b = new Date(o.to)
      if (a > b) throw Error('The end date must be on or after the start date.')
      if (id === 'days') return (+b - +a) / 86400000 + ' days'
      return (
        b.getUTCFullYear() -
        a.getUTCFullYear() -
        Number(o.to.slice(5) < o.from.slice(5)) +
        ' completed years'
      )
    }
    case 'count':
      return (
        (o.text.match(/\S+/gu) || []).length +
        ' words · ' +
        Array.from(o.text).length +
        ' characters (including spaces)'
      )
    case 'changeCase':
      return o.style === 'UPPERCASE'
        ? o.text.toUpperCase()
        : o.style === 'lowercase'
          ? o.text.toLowerCase()
          : o.text.toLowerCase().replace(/(^|\s)\p{L}/gu, (s) => s.toUpperCase())
    case 'fileInfo':
      return files
        .map((file) =>
          [
            file.name,
            bytes(file.size),
            file.type || 'Unknown type',
            new Date(file.lastModified).toLocaleString(),
          ].join(' · '),
        )
        .join('\n')
    case 'same': {
      const [a, b] = await Promise.all(
        files.map(async (file) => new Uint8Array(await file.arrayBuffer())),
      )
      return a.length === b.length && a.every((v, i) => v === b[i])
        ? 'Identical bytes'
        : 'The files differ'
    }
    case 'zip': {
      const entries: Record<string, Uint8Array> = {}
      for (const [i, file] of files.entries())
        entries[i + 1 + '-' + file.name.replace(/[\\/]/g, '_')] = new Uint8Array(
          await file.arrayBuffer(),
        )
      return archive(entries)
    }
    case 'combineText':
      return new File(
        [(await Promise.all(files.map((file) => file.text()))).join('\n\n')],
        'combined.txt',
        { type: 'text/plain' },
      )
    case 'textPdf':
    case 'office':
      return printable(id === 'office' ? await officeText(f) : await f.text(), job)
    default:
      throw Error('Tool unavailable.')
  }
}
