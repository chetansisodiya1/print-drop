import { expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { capturePrints, readPrint } from './printCapture'
import { test } from './shop'

const sample = (name: string) => resolve('../backend/src/test/resources/documents', name)
const endpoint = '/api/shop/tools/office-pdf'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const file = (page: Page) => page.locator('.office-tool input[type=file]')
const result = (page: Page) => page.locator('.office-tool .dt-result')
const download = (page: Page) => result(page).getByRole('link', { name: 'Download' })

async function fits(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1)
}

async function open(page: Page) {
  await page.goto('/dashboard/tools')
  await button(page, 'Office to PDF').click()
  await expect(page.locator('.office-privacy')).toContainText('temporary copy')
}

async function convert(page: Page) {
  await button(page, 'Convert to PDF').click()
  await expect(page.getByRole('img', { name: 'PDF preview' })).toBeVisible({ timeout: 20000 })
  await expect(download(page)).toBeVisible()
  await expect(button(page, 'Print PDF')).toBeInViewport({ ratio: 0.95 })
  await expect(download(page)).toBeInViewport({ ratio: 0.95 })
  // The fixed phone navigation must not cover either action.
  const dock = page.locator('.desk-dock')
  if (await dock.isVisible()) {
    const top = await dock.evaluate((el) => el.getBoundingClientRect().top)
    for (const action of [button(page, 'Print PDF'), download(page)]) {
      expect(await action.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
        top,
      )
    }
  }
  await fits(page)
}

test('Office PDF stays separate from the customer and order workflows', async ({
  page,
  customer,
  baseURL,
}) => {
  await expect(customer.getByText('Office to PDF')).toHaveCount(0)
  await expect(customer.locator('input[type=file]').first()).not.toHaveAttribute(
    'accept',
    /docx|xlsx|pptx/,
  )
  await page.goto('/dashboard/tools')
  const search = page.getByLabel('Search tools')
  for (const query of ['excel to pdf', 'pptx', 'Word to PDF']) {
    await search.fill(query)
    await expect(button(page, 'Office to PDF')).toBeVisible()
  }
  await button(page, 'Office to PDF').click()
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET') requests.push(request.url())
  })
  const prints = await capturePrints(page)
  await expect(page.locator('.office-privacy')).toContainText('private server')
  const original = await readFile(sample('Report.docx'))
  await file(page).setInputFiles({
    name: 'Counter sample.DOCX',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: original,
  })
  await expect(button(page, 'Convert to PDF')).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  expect(requests).toEqual([])
  const response = page.waitForResponse((r) => r.url().includes(endpoint))
  await convert(page)
  const pdf = await response
  expect(pdf.headers()['cache-control']).toBe('no-store')
  expect(pdf.request().headers()['content-type']).toBe('application/octet-stream')
  expect(pdf.url()).not.toContain('Counter')
  await expect(download(page)).toHaveAttribute('download', 'Counter sample.pdf')
  await expect(result(page)).toContainText('2 pages')
  await button(page, 'Next page').click()
  await expect(page.getByText('Page 2 of 2')).toBeVisible()
  const width = () => page.locator('.office-tool canvas').evaluate((el) => el.clientWidth)
  const beforeZoom = await width()
  await button(page, 'Zoom in').click()
  await expect(button(page, 'Fit page')).toBeVisible()
  await expect.poll(width).toBeGreaterThan(beforeZoom)
  await fits(page)
  const start = page.waitForEvent('download')
  await download(page).click()
  const saved = await start
  expect(saved.suggestedFilename()).toBe('Counter sample.pdf')
  const savedData = await readFile(await saved.path())
  expect(savedData.equals(await pdf.body())).toBeTruthy()
  expect((await PDFDocument.load(savedData)).getPageCount()).toBe(2)
  await button(page, 'Print PDF').click()
  await expect.poll(() => prints).toEqual(['Counter sample.pdf'])
  const printed = await readPrint(page)
  if (printed instanceof PDFDocument) expect(printed.getPageCount()).toBe(2)
  else expect(printed.colours).toHaveLength(2)
  expect(requests).toEqual([baseURL + endpoint + '?format=docx&fitColumns=false'])
  await button(page, 'Clear').click()
  await expect(result(page)).toHaveCount(0)
  await expect(page.locator('.office-tool canvas')).toHaveCount(0)
  await expect(page.locator('.office-tool')).not.toContainText('Counter sample')
  expect(await readFile(sample('Report.docx'))).toEqual(original)
  await page.goto('/dashboard')
  await expect(page.getByRole('heading', { name: 'No orders here yet' })).toBeVisible()
})

test('Excel fit is optional and a replacement slide deck opens at its original size', async ({
  page,
  customer,
}, info) => {
  await customer.close()
  if (info.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 740 })
  await open(page)
  await file(page).setInputFiles(sample('Sales.xlsx'))
  const fit = page.getByRole('checkbox', { name: /Fit columns/ })
  await expect(fit).not.toBeChecked()
  await fits(page)
  await convert(page)
  const original = await result(page).textContent()
  await button(page, 'Next page').click()
  await fit.check()
  await expect(download(page)).toHaveCount(0)
  await convert(page)
  await expect(result(page)).not.toHaveText(original!)
  await expect(page.getByText('Page 1 of 4')).toBeVisible()
  await file(page).setInputFiles(sample('Slides.pptx'))
  await expect(fit).toHaveCount(0)
  await expect(download(page)).toHaveCount(0)
  await convert(page)
  await expect(result(page)).toContainText('Slides.pdf')
  await expect(result(page)).toContainText('2 pages')
  const box = await page.locator('.office-tool canvas').boundingBox()
  expect(box!.width).toBeGreaterThan(box!.height)
  await button(page, 'All tools').click()
  await button(page, 'Office to PDF').click()
  await expect(result(page)).toHaveCount(0)
  await expect(button(page, 'Choose file')).toBeVisible()
})

test('invalid, interrupted and unavailable conversions cannot leave an old preview', async ({
  page,
  customer,
}) => {
  await customer.close()
  await open(page)
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') requests.push(request.url())
  })
  for (const [name, buffer] of [
    ['invalid.pptx', Buffer.from('invalid')],
    ['empty.xlsx', Buffer.alloc(0)],
    ['protected.docx', Buffer.from([208, 207, 17, 224])],
    ['macro.docm', Buffer.from([80, 75, 3, 4])],
  ] as const) {
    await file(page).setInputFiles({ name, buffer, mimeType: 'application/octet-stream' })
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(button(page, 'Convert to PDF')).toHaveCount(0)
    await expect(download(page)).toHaveCount(0)
  }
  expect(requests).toEqual([])
  await file(page).setInputFiles(sample('Report.docx'))
  let release!: () => void
  const delay = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    '**/office-pdf?*',
    async (route) => {
      await delay
      await route
        .fulfill({ path: sample('Project.pdf'), contentType: 'application/pdf' })
        .catch(() => {})
    },
    { times: 1 },
  )
  await button(page, 'Convert to PDF').click()
  await expect.poll(() => requests.length).toBe(1)
  await button(page, 'Cancel').click()
  await expect(button(page, 'Convert to PDF')).toBeVisible()
  await file(page).setInputFiles(sample('Slides.pptx'))
  release()
  await page.route(
    '**/office-pdf?*',
    (route) => route.fulfill({ status: 503, body: 'Unavailable' }),
    { times: 1 },
  )
  await button(page, 'Convert to PDF').click()
  await expect(page.getByRole('alert')).toContainText('Office to Printable Text')
  await expect(button(page, 'Open Office to Printable Text')).toBeVisible()
  await expect(download(page)).toHaveCount(0)
  await convert(page)
  await expect(result(page)).toContainText('Slides.pdf')
  expect(requests).toHaveLength(3)
})

test('offline conversion has a local text alternative and never uploads a selected file', async ({
  page,
  customer,
}) => {
  await customer.close()
  await page.goto('/dashboard/tools')
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET') requests.push(r.url())
  })
  await page.route('**/office-pdf/availability', (route) => route.fulfill({ json: false }))
  await button(page, 'Office to PDF').click()
  await expect(page.getByRole('alert')).toContainText('offline')
  await file(page).setInputFiles(sample('Report.docx'))
  await expect(page.locator('.office-selected')).toContainText('Report.docx')
  await expect(button(page, 'Convert to PDF')).toHaveCount(0)
  await button(page, 'Open Office to Printable Text').click()
  await expect(page.getByRole('heading', { name: 'Office to Printable Text' })).toBeVisible()
  await expect(page.locator('.tool-work form')).toContainText('Report.docx')
  await expect(page.locator('.dt-result')).toHaveCount(0)
  await button(page, 'Office to Printable Text').click()
  await expect(page.locator('.dt-result')).toBeVisible()
  expect(requests).toEqual([])
})

test('local text copies leave hidden content, formulas and speaker notes out of the printout', async ({
  page,
  customer,
}) => {
  await customer.close()
  await page.goto('/dashboard/tools')
  await button(page, 'Files').click()
  const tool = button(page, 'Office to Printable Text')
  await tool.click()
  const pick = page.locator('.tool-work input[type=file]')
  const output = page.locator('.tool-work .dt-result')
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET') requests.push(request.url())
  })
  // The text tool writes raster pages, so capture the actual lines sent to its canvas.
  const lines = await page.evaluateHandle(() => {
    const written: string[] = []
    const draw = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      written.push(text)
      draw.call(this, text, ...args)
    }
    return written
  })
  async function printout() {
    await expect(output).toHaveCount(0)
    await tool.click()
    await expect(output).toBeVisible({ timeout: 15000 })
    return lines.evaluate((written) => written.splice(0).join('\n'))
  }
  await pick.setInputFiles(sample('Sales.xlsx'))
  const sales = await printout()
  expect(sales).toContain('ID-202')
  expect(sales).toContain('Visible summary')
  expect(sales).not.toMatch(/Do not publish|SUM\(/)
  await pick.setInputFiles(sample('Slides.pptx'))
  const slides = await printout()
  expect(slides).toContain('Monthly sales')
  expect(slides).toContain('Print schedules')
  expect(slides).not.toMatch(/Internal draft|Private notes|ID-202/)

  const parts = unzipSync(await readFile(sample('Sales.xlsx')))
  const rels = 'xl/_rels/workbook.xml.rels'
  parts[rels] = strToU8(strFromU8(parts[rels]).replaceAll('/xl/worksheets/', 'worksheets/'))
  const sheet = 'xl/worksheets/sheet1.xml'
  parts[sheet] = strToU8(
    strFromU8(parts[sheet])
      .replace('min="2" max="2"', 'min="2" max="2" hidden="1"')
      .replace('<row r="2">', '<row r="2" hidden="true">')
      .replace('<f>SUM(D3:J3)</f><v></v>', '<f>SUM(D3:J3)</f><v>28.00</v>'),
  )
  const selectWorkbook = () =>
    pick.setInputFiles({
      name: 'Counter.xlsx',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(zipSync(parts)),
    })
  await selectWorkbook()
  const filtered = await printout()
  expect(filtered).toContain('28.00')
  expect(filtered).toContain('ID-003')
  expect(filtered).not.toMatch(/Do not publish|Central|ID-002|Branch|SUM\(/)
  delete parts[rels]
  await selectWorkbook()
  await tool.click()
  await expect(page.getByRole('alert')).toContainText('document structure')
  await expect(output).toHaveCount(0)
  expect(requests).toEqual([])
})
