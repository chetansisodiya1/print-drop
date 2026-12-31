import { defineConfig } from '@playwright/test'

const baseURL = process.env.PRINTDROP_TEST_ORIGIN
const backend = process.env.PRINTDROP_TEST_API
if (!baseURL || !backend) throw new Error('Run npm test to start the isolated PrintDrop backend.')
const output = '.vite/test-build'

export default defineConfig({
  testDir: './tests',
  use: { baseURL },
  expect: { timeout: 10_000 },
  timeout: 60_000,
  workers: 2,
  webServer: {
    command: `vite build --outDir ${output} && vite preview --outDir ${output} --host 127.0.0.1 --port ${new URL(baseURL).port}`,
    url: baseURL,
    env: { PRINTDROP_BACKEND_ORIGIN: backend, VITE_DEFAULT_SHOP: '' },
  },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium' } },
    { name: 'mobile', use: { browserName: 'webkit', viewport: { width: 360, height: 800 } } },
  ],
})
