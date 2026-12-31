import type { Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'

type Output = { pdf: string } | { html: string; colours: (number[] | null)[] }
type PrintWindow = Window & {
  recordPrint: (name: string) => Promise<void>
  output: Promise<Output>
}

// Exercise the real document loading and decoding, but replace the last native
// print call so these tests can never send a job to a connected printer.
export async function capturePrints(page: Page) {
  const printed: string[] = []
  await page.exposeFunction('recordPrint', (name: string) => {
    printed.push(name)
  })
  await page.evaluate(() => {
    const log = window as unknown as PrintWindow
    async function readOutput(frame: HTMLIFrameElement): Promise<Output> {
      if (frame.src) {
        const file = await (await fetch(frame.src)).blob()
        return new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve({ pdf: String(reader.result).split(',')[1] })
          reader.onerror = reject
          reader.readAsDataURL(file)
        })
      }
      const doc = frame.contentDocument!
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      const colours = Array.from(doc.querySelectorAll('main'), (sheet) => {
        const image = sheet.querySelector('img')
        if (!image) return null
        ctx.drawImage(
          image,
          Math.floor(image.naturalWidth / 2),
          Math.floor(image.naturalHeight / 2),
          1,
          1,
          0,
          0,
          1,
          1,
        )
        return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
      })
      return { colours, html: doc.documentElement.outerHTML }
    }
    const frames = HTMLIFrameElement.prototype
    const contentWindow = Object.getOwnPropertyDescriptor(frames, 'contentWindow')!.get!
    Object.defineProperty(frames, 'contentWindow', {
      configurable: true,
      get(this: HTMLIFrameElement) {
        const child: Window | null = contentWindow.call(this)
        if (child) {
          child.print = () => {
            log.output = readOutput(this)
            void log.recordPrint(this.title)
            child.dispatchEvent(new Event('afterprint'))
          }
        }
        return child
      },
    })
  })
  return printed
}

export async function readPrint(page: Page) {
  const output = await page.evaluate(() => (window as unknown as PrintWindow).output)
  if ('pdf' in output) return PDFDocument.load(output.pdf)
  return output
}
