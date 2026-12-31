import { cpSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'

// A sign-in started with an old localhost bookmark would lose its session at the
// registered 127.0.0.1 callback. Route the browser to that host before login.
function canonicalLocalHost(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((req, res, next) => {
    const port = req.socket.localPort
    if (
      req.method !== 'GET' ||
      req.headers.host !== `localhost:${port}` ||
      !req.url?.startsWith('/')
    )
      return next()

    res.writeHead(302, {
      Location: `http://127.0.0.1:${port}${req.url}`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    })
    res.end()
  })
}

// The classic OCR worker resolves scripts and language data by filename.
// Serve the same small allowlist in development and in the built site.
const ocrAssets = new Map([
  ['worker.min.js', 'tesseract.js/dist/worker.min.js'],
  ['worker.min.js.LICENSE.txt', 'tesseract.js/dist/worker.min.js.LICENSE.txt'],
  ['LICENSE.txt', 'tesseract.js-core/LICENSE'],
  ...['', '-simd', '-relaxedsimd'].map((variant): [string, string] => {
    const name = 'tesseract-core' + variant + '-lstm.wasm.js'
    return [name, 'tesseract.js-core/' + name]
  }),
  ...['eng', 'hin'].map((code): [string, string] => {
    const name = code + '.traineddata.gz'
    return [name, '@tesseract.js-data/' + code + '/4.0.0_best_int/' + name]
  }),
])

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backend = env.PRINTDROP_BACKEND_ORIGIN || 'http://127.0.0.1:8081'
  const proxy = { '/api': backend, '/auth': backend }
  const site = { host: '127.0.0.1', port: 5174, strictPort: true, proxy }
  return {
    plugins: [
      react(),
      {
        name: 'printdrop-ocr-resources',
        configureServer(server) {
          server.middlewares.use('/ocr', (req, res, next) => {
            const name = req.url?.split('?')[0].slice(1) ?? ''
            const asset = ocrAssets.get(name)
            if (!asset) return next()
            res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
            res.end(readFileSync(join('node_modules', asset)))
          })
        },
        writeBundle({ dir }) {
          if (!dir) return
          for (const [name, asset] of ocrAssets) {
            cpSync(join('node_modules', asset), join(dir, 'ocr', name))
          }
        },
      },
      {
        name: 'printdrop-local-origin',
        configureServer: canonicalLocalHost,
        configurePreviewServer: canonicalLocalHost,
      },
      {
        name: 'printdrop-pdf-resources',
        apply: 'build',
        // PDF.js looks up font, character map and image decoder files by name.
        writeBundle({ dir }) {
          if (!dir) return
          for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs', 'LICENSE']) {
            cpSync(join('node_modules/pdfjs-dist', folder), join(dir, 'pdfjs', folder), {
              recursive: true,
            })
          }
        },
      },
    ],
    optimizeDeps: { include: ['pdf-lib', 'pdfjs-dist'] },
    server: {
      ...site,
      watch: { ignored: ['**/.vite/test-build/**'] },
    },
    preview: site,
  }
})
