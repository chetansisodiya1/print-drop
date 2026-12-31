// Invoked by StorageCheck with short-lived links on stdin. Never log a Playwright
// error, trace or network request here. They can include the full signed URL.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium, webkit } from '@playwright/test'
import { build } from 'vite'

async function check() {
  const input = JSON.parse(readFileSync(0, 'utf8'))
  if (input.origin !== 'http://127.0.0.1:5174') return 1
  const engine = { chromium, webkit }[process.argv[2]]
  const result = await build({
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'src/api/http.ts', formats: ['iife'], name: 'PrintDropApi' },
    },
  })
  const bundle = [result]
    .flat()
    .flatMap((item) => item.output)
    .find((item) => item.isEntry)
  // Actual loopback navigation is necessary for Chromium's network permission
  // checks. Keep links, credentials and file data out of this test server.
  const site = createServer((request, response) => {
    if (request.method !== 'GET' || request.url !== '/storage-check') {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, {
      'Content-Type': 'text/html',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    })
    response.end('<!doctype html><title>Storage check</title>')
  })
  try {
    await new Promise((resolve, reject) => {
      site.once('error', reject)
      site.listen(5174, '127.0.0.1', resolve)
    })
  } catch {
    return 5
  }
  let browser
  try {
    browser = await engine.launch()
    const page = await browser.newPage()
    await page.goto(input.origin + '/storage-check')
    await page.addScriptTag({ content: bundle.code })
    return await page.evaluate(async ({ origin, target, png, download }) => {
      if (location.origin !== origin) return 1
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
      const blob = new Blob([bytes], { type: 'image/png' })
      const signal = AbortSignal.timeout(35_000)
      let progress = 0
      try {
        await window.PrintDropApi.upload(target, blob, signal, (value) => (progress = value))
      } catch {
        return 2
      }
      try {
        const copy = await window.PrintDropApi.signedBlob(download, signal)
        const received = new Uint8Array(await copy.arrayBuffer())
        return progress === 100 &&
          copy.type === blob.type &&
          received.length === bytes.length &&
          received.every((value, index) => value === bytes[index])
          ? 0
          : 4
      } catch {
        return 3
      }
    }, input)
  } finally {
    site.close()
    await browser?.close()
  }
}

process.exitCode = await check().catch(() => 1)
