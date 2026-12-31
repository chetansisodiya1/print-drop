import { expect } from '@playwright/test'
import { PDFDocument, TextAlignment } from 'pdf-lib'
import { test } from './shop'

test('Hindi PDF form values stay editable and render in the local preview', async ({
  page,
  customer,
}, info) => {
  await customer.close()
  await page.goto('/dashboard/tools')
  await page.getByLabel('Search tools').fill('Fill PDF Form')
  await page.getByRole('button', { name: 'Fill PDF Form', exact: true }).click()
  const form = page.locator('.tool-work form')
  const source = await PDFDocument.create()
  const sheet = source.addPage([360, 240])
  const fields = source.getForm()
  fields.createTextField('Applicant').addToPage(sheet, { x: 30, y: 180, width: 300, height: 30 })
  const address = fields.createTextField('Address')
  address.enableMultiline()
  address.setAlignment(TextAlignment.Center)
  address.addToPage(sheet, { x: 30, y: 95, width: 300, height: 65 })
  fields.createTextField('Reference').addToPage(sheet, { x: 30, y: 42, width: 200, height: 28 })
  fields.createCheckBox('Verified').addToPage(sheet, { x: 300, y: 42, width: 24, height: 24 })
  const external: string[] = []
  const origin = new URL(page.url()).origin
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http') && (url.origin !== origin || request.method() !== 'GET'))
      external.push(url.pathname)
  })
  await form
    .locator('input[type=file]')
    .setInputFiles({
      name: 'Example.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(await source.save()),
    })
  const applicant = form.getByLabel('Applicant')
  const exportPdf = form.getByRole('button', { name: 'Fill PDF Form', exact: true })
  await applicant.fill('रिया 🌻')
  await exportPdf.click()
  await expect(form.getByRole('alert')).toContainText('Applicant')
  await expect(applicant).toHaveValue('रिया 🌻')
  await expect(form.locator('a[download]')).toHaveCount(0)
  const name = 'रिया शर्मा'
  const lines = '१२, लक्ष्मी नगर\nइंदौर, MP 452001'
  await applicant.fill(name)
  await form.getByLabel('Address').fill(lines)
  await form.getByLabel('Reference').fill('Riya 123')
  await form.getByLabel('Verified').check()
  await exportPdf.click()
  const output = form.locator('a[download]')
  await expect(output).toBeVisible()
  const data = await output.evaluate(async (a) =>
    Array.from(new Uint8Array(await (await fetch((a as HTMLAnchorElement).href)).arrayBuffer())),
  )
  const saved = (await PDFDocument.load(Uint8Array.from(data))).getForm()
  expect(saved.getTextField('Applicant').getText()).toBe(name)
  expect(saved.getTextField('Applicant').isReadOnly()).toBe(false)
  expect(saved.getTextField('Address').getText()?.replaceAll('\r\n', '\n')).toBe(lines)
  expect(saved.getTextField('Reference').getText()).toBe('Riya 123')
  expect(saved.getCheckBox('Verified').isChecked()).toBe(true)
  await form.getByRole('button', { name: 'Preview PDF' }).click()
  const preview = form.locator('canvas[aria-label="Output preview"]')
  await expect(preview).toBeVisible()
  // Inspect the text area inside the name field, excluding its border.
  const image = await preview.evaluate((canvas: HTMLCanvasElement) => {
    const scale = canvas.width / 360
    const data = canvas
      .getContext('2d')!
      .getImageData(34 * scale, 33 * scale, 140 * scale, 24 * scale).data
    return {
      ink: data.filter((channel, i) => i % 4 === 0 && channel < 100).length,
      url: canvas.toDataURL(),
    }
  })
  await info.attach('PDF preview', {
    body: Buffer.from(image.url.split(',')[1], 'base64'),
    contentType: 'image/png',
  })
  expect(image.ink).toBeGreaterThan(200)
  expect(external).toEqual([])
})
