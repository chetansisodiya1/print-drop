import { expect, type Page } from '@playwright/test'
import { attach, openOrder, signedDocument, submit, test } from './shop'
import { inflateSync } from 'node:zlib'
import { Duplex, PageSizes, PDFDict, PDFDocument, PDFName, PDFRawStream, rgb } from 'pdf-lib'
import { capturePrints, readPrint } from './printCapture'

function artwork(pdf: PDFDocument) {
  return pdf.getPages().map((page) => {
    const resources = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict)
    const item = resources && pdf.context.lookup(resources.values()[0])
    return item instanceof PDFRawStream ? item : null
  })
}

test('a guest sends two files and the shop prints only the selected one', async ({
  page: shop,
  customer,
}) => {
  await attach(customer, 'Resume.pdf', 'Hills.jpg')
  const code = await submit(customer)
  await expect(customer.getByText('Resume.pdf')).toHaveCount(0)
  await openOrder(shop, code)
  const printed = await capturePrints(shop)
  await shop.getByRole('button', { name: 'Print Resume.pdf' }).click()
  await shop.getByRole('button', { name: 'Go back' }).click()
  await expect(shop.getByRole('button', { name: 'Accept order' })).toBeEnabled()
  expect(printed).toEqual([])

  await shop.getByRole('button', { name: 'Print Hills.jpg' }).click()
  await expect(shop.getByRole('dialog')).toContainText('Hills.jpg')
  await shop.getByRole('button', { name: 'Accept & print' }).click()
  await expect.poll(() => printed).toEqual(['Hills.jpg'])
  const output = await readPrint(shop)
  if (output instanceof PDFDocument) {
    expect(output.getPageCount()).toBe(1)
    expect(artwork(output)[0]?.dict.get(PDFName.of('ColorSpace'))?.toString()).toBe('/DeviceRGB')
  } else {
    expect(output.colours).toHaveLength(1)
    expect(new Set(output.colours[0]).size).toBeGreaterThan(1)
  }
  await expect(shop.getByRole('button', { name: 'Mark ready' })).toBeEnabled()
  await customer.getByRole('button', { name: 'Refresh order status' }).click()
  await expect(customer.getByRole('heading', { name: 'Printing now' })).toBeVisible()
  await expect(customer.getByRole('button', { name: 'Cancel order' })).toHaveCount(0)
})

test('custom page order and five copies are applied before opening the print dialog', async ({
  page,
  customer,
}) => {
  const source = await PDFDocument.create()
  // Solid colours let us identify the exact pages after conversion to greyscale.
  for (const color of [rgb(1, 0, 0), rgb(0, 1, 0), rgb(1, 1, 1), rgb(0, 0, 1)]) {
    source.addPage([200, 300]).drawRectangle({ width: 200, height: 300, color })
  }
  await customer.locator('input[type=file]').setInputFiles({
    name: 'Colours.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await source.save()),
  })
  const option = (name: string) => customer.getByRole('button', { name, exact: true })
  for (let i = 1; i < 5; i++) await option('Add a copy').click()
  await option('Custom').click()
  await customer.getByLabel('Page range').fill('4, 2')
  await option('A3').click()
  await option('B&W').click()
  await option('Review order').click()
  await expect(customer.locator('.review-files .print-count strong')).toHaveText('10')
  await option('Send print request').click()
  const code = await customer.locator('.ticket-code').innerText()
  await openOrder(page, code)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const printed = await capturePrints(page)
  await expect(page.locator('.print-count')).toHaveText('10 printed pages · 10 sheets')
  await button('Print Colours.pdf').click()
  await expect(page.getByRole('dialog')).toContainText('All pages and 1 copy')
  await button('Accept & print').click()
  await expect.poll(() => printed, { timeout: 15000 }).toEqual(['Colours.pdf'])
  const output = await readPrint(page)
  const expected = [29, 149, 29, 149, 29, 149, 29, 149, 29, 149]
  if (output instanceof PDFDocument) {
    const prefs = output.catalog.getViewerPreferences()!
    expect(prefs.getDuplex()).toBe(Duplex.Simplex)
    expect(prefs.getNumCopies()).toBe(1)
    expect(prefs.getPickTrayByPDFSize()).toBe(true)
    for (const p of output.getPages()) expect([p.getWidth(), p.getHeight()]).toEqual(PageSizes.A3)
    const images = artwork(output)
    expect(new Set(images).size).toBe(2)
    const shades = images.slice(0, 2).map((image) => {
      expect(image!.dict.get(PDFName.of('ColorSpace'))?.toString()).toBe('/DeviceGray')
      return inflateSync(image!.getContents())[0]
    })
    expect(images.map((img) => shades[images.indexOf(img)])).toEqual(expected)
  } else {
    expect(output.html).toContain('size: A3')
    expect(output.colours).toEqual(expected.map((g) => [g, g, g]))
  }
  await expect(button('Mark ready')).toBeEnabled()
})

test('two five-page duplex copies start on separate sheets and count ten printed pages', async ({
  page,
  customer,
}) => {
  await attach(customer, 'Project.pdf')
  await customer.getByRole('button', { name: 'Add a copy' }).click()
  await customer.getByRole('button', { name: 'Double', exact: true }).click()
  await openOrder(page, await submit(customer))
  await page.getByRole('button', { name: 'Accept order' }).click()
  await expect(page.locator('.status')).toHaveText('Accepted')
  await expect(page.locator('.print-count strong')).toHaveText('10')
  await expect(page.locator('.print-summary')).toContainText('11 pages in preview · 6 sheets')
  await expect(page.locator('.print-summary')).toContainText('1 blank back')
  const printed = await capturePrints(page)
  await page.getByRole('button', { name: 'Print Project.pdf' }).click()
  await expect.poll(() => printed, { timeout: 15000 }).toEqual(['Project.pdf'])
  const output = await readPrint(page)
  const contents = output instanceof PDFDocument ? artwork(output) : output.colours
  expect(contents).toHaveLength(11)
  expect(contents.map(Boolean)).toEqual(Array.from({ length: 11 }, (_, i) => i !== 5))
  if (output instanceof PDFDocument) {
    expect(output.catalog.getViewerPreferences()?.getDuplex()).toBe(Duplex.DuplexFlipLongEdge)
    for (let i = 0; i < 5; i++) expect(contents[i]).toBe(contents[i + 6])
    for (const p of output.getPages()) expect([p.getWidth(), p.getHeight()]).toEqual(PageSizes.A4)
  } else {
    expect(output.html).toContain('size: A4')
  }
  await expect(page.locator('.status')).toHaveText('Printing')
  await expect(page.getByRole('button', { name: 'Mark ready' })).toBeEnabled()
})

test('a landscape page between two portrait pages fits on one sheet', async ({
  page,
  customer,
  browserName,
}) => {
  const source = await PDFDocument.create()
  for (const width of [200, 400, 200]) {
    const page = source.addPage([width, 300])
    page.drawRectangle({ width, height: 300, color: rgb(1, 0, 0) })
    page.drawText('Bottom of page', { x: 10, y: 5, size: 12 })
  }
  await customer.locator('input[type=file]').setInputFiles({
    name: 'Mixed.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await source.save()),
  })
  const option = (name: string) => customer.getByRole('button', { name, exact: true })
  await option('Colour').click()
  await option('Review order').click()
  await option('Send print request').click()
  const code = await customer.locator('.ticket-code').innerText()
  await openOrder(page, code)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const printed = await capturePrints(page)
  await button('Print Mixed.pdf').click()
  await button('Accept & print').click()
  await expect.poll(() => printed, { timeout: 15000 }).toEqual(['Mixed.pdf'])
  const output = await readPrint(page)
  let pdf: PDFDocument
  if (output instanceof PDFDocument) {
    // Unannotated colour PDF pages retain vector text and artwork.
    for (const art of artwork(output)) {
      expect(art?.dict.get(PDFName.of('Subtype'))?.toString()).toBe('/Form')
    }
    pdf = output
  } else {
    expect(output.colours).toEqual(Array(3).fill([255, 0, 0]))
    if (browserName !== 'chromium') return
    // Exercise Chromium's paged layout. A viewport-height landscape sheet
    // would overflow and split into two pages after a portrait sheet.
    await page.setContent(output.html)
    pdf = await PDFDocument.load(await page.pdf({ preferCSSPageSize: true }))
  }
  expect(pdf.getPages().map((p) => p.getWidth() > p.getHeight())).toEqual([false, true, false])
})

async function acceptedOrder(page: Page, customer: Page) {
  await attach(customer, 'Resume.pdf', 'Poster.png')
  await openOrder(page, await submit(customer))
  await page.getByRole('button', { name: 'Accept order' }).click()
  await expect(page.locator('.status')).toHaveText('Accepted')
}

test('stopping preparation releases the file without opening a print dialog', async ({
  page,
  customer,
}) => {
  await acceptedOrder(page, customer)
  const printed = await capturePrints(page)
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    signedDocument,
    async (route) => {
      await held
      await route.continue()
    },
    { times: 1 },
  )
  const download = page.waitForRequest(signedDocument)
  const print = page.getByRole('button', { name: 'Print Poster.png' })
  await print.click()
  await download
  await page.getByRole('button', { name: 'Stop preparing' }).click()
  release()
  await expect(print).toBeEnabled()
  expect(printed).toEqual([])
  await expect(page.getByRole('alert')).toHaveCount(0)
  await print.click()
  await expect.poll(() => printed).toEqual(['Poster.png'])
})

test('a failed print advances only on successful retry', async ({ page, customer }) => {
  await acceptedOrder(page, customer)
  const printed = await capturePrints(page)
  await page.route(
    signedDocument,
    (route) =>
      route.fulfill({
        body: 'incomplete',
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': new URL(page.url()).origin },
      }),
    {
      times: 1,
    },
  )
  await page.getByRole('button', { name: 'Print Poster.png' }).click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('incomplete')
  expect(printed).toEqual([])
  await expect(page.locator('.status')).toHaveText('Accepted')
  await alert.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(() => printed).toEqual(['Poster.png'])
  await expect(alert).toHaveCount(0)
  await page.getByRole('button', { name: 'Print Resume.pdf' }).click()
  await expect.poll(() => printed, { timeout: 15000 }).toEqual(['Poster.png', 'Resume.pdf'])
  await expect(page.getByRole('button', { name: 'Print Resume.pdf' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Mark as printing' })).toHaveCount(0)
  await expect(page.locator('.status')).toHaveText('Printing')
  await expect(page.getByRole('button', { name: 'Print Resume.pdf' })).toBeEnabled()
  await page.getByRole('button', { name: 'Mark ready' }).click()
  await expect(page.locator('.status')).toHaveText('Ready for pickup')
  await expect(page.getByRole('button', { name: /^Print / })).toHaveCount(0)
  await page.getByRole('button', { name: 'Mark collected' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark collected' }).click()
  await expect(page.getByText('The customer collected this order.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Print / })).toHaveCount(0)
  await customer.reload()
  await expect(customer.getByRole('heading', { name: 'Prints collected' })).toBeVisible()
})

test('finding a second file and previewing it waits for acceptance and never starts printing', async ({
  page,
  customer,
}) => {
  const printed = await capturePrints(page)
  const downloads: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/download-link')) downloads.push(request.url())
  })
  await attach(customer, 'Hills.jpg', 'Resume.pdf')
  const code = await submit(customer)
  await page.getByRole('button', { name: 'Refresh orders' }).click()
  const row = page.getByRole('link', { name: 'Review & print · ' + code })
  await expect(row).toContainText('Hills.jpg')
  const search = page.getByRole('searchbox', { name: /Search by order code or file name/ })
  await search.fill('resume.pdf')
  await expect(row).toContainText('Resume.pdf')
  expect(page.url()).not.toContain('resume')
  await expect(row).not.toHaveAttribute('href', /resume/i)
  await row.click()
  await page.getByRole('button', { name: 'Preview Resume.pdf' }).click()
  await expect(page.getByRole('dialog')).toContainText('Nothing will print')
  await page.getByRole('button', { name: 'Go back' }).click()
  await expect(page.locator('.status')).toHaveText('Submitted')
  expect(downloads).toEqual([])
  await page.getByRole('button', { name: 'Preview Resume.pdf' }).click()
  await page.getByRole('button', { name: 'Accept & preview' }).click()
  const dialog = page.getByRole('dialog', { name: 'Resume.pdf' })
  await expect(dialog.getByRole('img', { name: 'Document preview' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Next page' }).click()
  await expect(dialog.getByText('Page 2 of 3')).toBeVisible()
  await dialog.getByRole('button', { name: 'Zoom in' }).click()
  await expect(dialog.getByRole('button', { name: 'Fit page' })).toBeVisible()
  await expect(dialog.getByRole('img', { name: 'Document preview' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('.status')).toHaveText('Accepted')
  expect(printed).toEqual([])
  expect(downloads).toHaveLength(1)
  await page.getByRole('link', { name: 'Order queue', exact: true }).click()
  await expect(search).toHaveValue('resume.pdf')
  await expect(page.getByRole('link', { name: 'Print files · ' + code })).toContainText(
    'Resume.pdf',
  )
  expect(page.url()).not.toContain('resume')
})
