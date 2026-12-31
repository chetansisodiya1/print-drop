import { zipSync } from 'fflate'
import { canvasFor } from './files'
import type { PDFDocument } from 'pdf-lib'
export type Options = Record<string, string>
export type Output = File | string
export function save(data: Uint8Array, name: string, type: string) {
  return new File([new Uint8Array(data)], name, { type })
}
export function archive(entries: Record<string, Uint8Array>) {
  return save(zipSync(entries, { level: 0 }), 'documents.zip', 'application/zip')
}
export async function finish(doc: PDFDocument) {
  if (!doc.getPageCount()) throw Error('Keep at least one page.')
  return save(await doc.save(), 'printdrop.pdf', 'application/pdf')
}
export function surface(w: number, h: number) {
  if (w < 1 || h < 1 || w > 16384 || h > 16384 || w * h > 16000000)
    throw Error('Try fewer pages or smaller dimensions (up to 16 megapixels).')
  return canvasFor(w, h)
}
export const paper: Record<string, [number, number]> = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
  A3: [841.89, 1190.55],
  A5: [419.53, 595.28],
}
