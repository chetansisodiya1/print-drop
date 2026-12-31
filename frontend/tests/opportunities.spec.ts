import { expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { test } from './shop'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search forms' })
async function fits(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1)
}

test('one local search and combined filters keep the position, while alert links stay separate from official links', async ({
  customer,
}) => {
  const calls: string[] = []
  customer.on('request', (r) => {
    if (r.url().includes('/api/') || r.url().startsWith('https://')) calls.push(r.url())
  })
  const path = customer.url().replace(/order$/, 'forms')
  await customer.goto(path)
  const box = search(customer)
  await expect(box).toBeVisible()
  await expect(customer.getByRole('searchbox')).toHaveCount(1)
  await customer.keyboard.press((await box.getAttribute('aria-keyshortcuts'))!)
  await expect(box).toBeFocused()
  await customer.setViewportSize({ width: 320, height: 615 })
  await fits(customer)
  const n = calls.length
  await button(customer, 'Vacancies').click()
  await box.fill('उत्तराखंड पुलिस 12th')
  await expect(customer.locator('.form-results li')).toHaveCount(1)
  await expect(customer.locator('.form-results li')).toContainText('180 posts')
  await box.fill('१२वीं पास सरकारी नौकरी पुलिस')
  await expect(customer.getByRole('heading', { name: /Uttarakhand Police/ })).toBeVisible()
  await box.fill('govt police 12th pass')
  await button(customer, 'Filter forms').click()
  await customer.getByRole('combobox', { name: 'Availability', exact: true }).selectOption('SOON')
  await button(customer, 'Apply filters').click()
  await expect(customer.getByRole('heading', { name: /Uttarakhand Police/ })).toBeVisible()
  await expect(customer.locator('.active-criteria')).toContainText('Closing in the next 7 days')
  await button(customer, 'Clear filters').click()
  await box.clear()
  await box.pressSequentially('police 12')
  await expect(customer.locator('.form-results li')).toHaveCount(1)
  await button(customer, 'Filter forms').click()
  await customer.getByRole('combobox', { name: 'Area', exact: true }).selectOption('UK')
  await customer
    .getByRole('combobox', { name: 'Qualification or study level', exact: true })
    .selectOption('class11-12')
  await customer
    .getByRole('combobox', { name: 'Availability', exact: true })
    .selectOption('INFORMATION')
  await customer.getByLabel('Deadline on or before').fill('2099-12-31')
  await button(customer, 'Apply filters').click()
  const alert = customer.getByRole('link', { name: /Uttarakhand Police Constable/ })
  await expect(alert).toBeVisible()
  await expect(customer.getByRole('link', { name: 'Student Job Find' })).toHaveAttribute(
    'href',
    'https://studentjobfind.com/job/police-constable',
  )
  await expect(customer.locator('.active-criteria')).toContainText('Uttarakhand')
  await fits(customer)
  expect(calls.length).toBe(n)
  await alert.click()
  await expect(customer.getByText('180 posts')).toBeVisible()
  await expect(customer.getByRole('link', { name: 'Read on Student Job Find' })).toBeVisible()
  await expect(customer.getByRole('link', { name: 'Official notice' })).toHaveCount(0)
  await expect(button(customer, 'Send documents')).toHaveCount(0)
  await fits(customer)
  await customer.goBack()
  await expect(box).toHaveValue('police 12')
  await expect(alert).toBeFocused()
  await expect(button(customer, 'Vacancies')).toHaveAttribute('aria-pressed', 'true')
  await button(customer, 'Filter forms').click()
  await customer.getByLabel('Deadline on or before').fill('2000-01-01')
  await button(customer, 'Apply filters').click()
  await expect(customer.getByText(/No matches/)).toBeVisible()
  await button(customer, 'Show all forms').click()
  await expect(box).toHaveValue('')
  await expect(button(customer, 'All')).toHaveAttribute('aria-pressed', 'true')
  expect(
    calls.every((url) => url.startsWith(new URL(path).origin + '/api/') && !url.includes('police')),
  ).toBe(true)
})

test('a shared checklist opens without downloading the directory, and malformed links stay local', async ({
  customer,
}) => {
  const forms = customer.url().replace(/order$/, 'forms')
  const calls: string[] = []
  customer.on('request', (r) => {
    const url = new URL(r.url())
    if (url.pathname.startsWith('/api/') && url.pathname.includes('/forms/'))
      calls.push(url.pathname)
  })
  await customer.goto(forms + '?form=mp-mmvy')
  await expect(customer.getByText('Class 12 marksheet', { exact: true })).toBeVisible()
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatch(/\/forms\/listing\/mp-mmvy$/)
  await customer.goto(forms + '?form=not%2Fa%2Flisting')
  await expect(customer.getByText(/This listing is unavailable/)).toBeVisible()
  expect(calls).toHaveLength(1)
  await customer.getByRole('link', { name: 'All forms' }).click()
  await expect(search(customer)).toBeVisible()
  expect(calls.at(-1)).toMatch(/\/forms\/search$/)
  await search(customer).fill('govt scholarship assam')
  await expect(customer.getByRole('heading', { name: /Assam Public Merit/ })).toBeVisible()
})

test('a shared automatic listing recovers while the first public refresh is finishing', async ({
  customer,
}) => {
  const forms = customer.url().replace(/order$/, 'forms')
  let attempts = 0
  await customer.route('**/forms/listing/auto-mp-9001', async (route) => {
    if (++attempts === 1)
      return route.fulfill({ status: 404, json: { message: 'Not yet available' } })
    return route.continue()
  })
  await customer.goto(forms + '?form=auto-mp-9001')
  await expect(
    customer.getByRole('heading', { name: 'District library recruitment' }),
  ).toBeVisible()
  expect(attempts).toBe(2)
  await expect(customer.getByRole('alert')).toHaveCount(0)
})

test('scholarship guide, verified links, in-person details and shop-specific PDF approval', async ({
  customer,
  page,
}) => {
  await customer.goto(customer.url().replace(/order$/, 'forms'))
  await button(customer, 'Scholarships').click()
  await search(customer).fill('असम छात्रवृत्ति')
  await expect(
    customer.getByRole('heading', { name: 'Assam Public Merit Scholarship' }),
  ).toBeVisible()
  await search(customer).fill('assam merit')
  await button(customer, 'Filter forms').click()
  await customer.getByRole('combobox', { name: 'Area', exact: true }).selectOption('AS')
  await customer
    .getByRole('combobox', { name: 'Qualification or study level', exact: true })
    .selectOption('UG')
  await button(customer, 'Apply filters').click()
  const official = customer.getByRole('link', { name: 'Official website' })
  await expect(official).toHaveAttribute('href', 'https://education.assam.gov.in/merit')
  await customer.getByRole('link', { name: /Assam Public Merit/ }).click()
  await expect(official).toHaveAttribute('href', 'https://education.assam.gov.in/merit')
  await expect(customer.getByRole('link', { name: 'Scheme guidelines' })).toHaveAttribute(
    'href',
    /assam\.gov\.in\/merit\.pdf$/,
  )
  await expect(customer.getByRole('link', { name: 'Application portal' })).toHaveAttribute(
    'href',
    'https://scholarships.gov.in/apply',
  )
  await expect(customer.getByText('₹5,000 per year')).toBeVisible()
  await expect(customer.getByRole('heading', { name: 'Keep handy at the counter' })).toBeVisible()
  await expect(customer.getByText('Your active mobile number', { exact: true })).toBeVisible()
  await expect(button(customer, 'Send documents')).toHaveCount(0)
  await expect(customer.locator('input:not([type="checkbox"]),textarea,select')).toHaveCount(0)
  await button(customer, 'Bring to shop').click()
  await expect(customer.locator('.visit-info')).toContainText('12 Station Road')
  await fits(customer)

  await page.goto('/dashboard/catalogue')
  const catalogueSearch = page.getByRole('searchbox', { name: 'Search catalogue' })
  await catalogueSearch.fill('असम छात्रवृत्ति')
  await expect(button(page, 'Review notice')).toHaveCount(1)
  await catalogueSearch.fill('merit assam')
  await button(page, 'Review notice').click()
  await expect(page.getByLabel('Document name', { exact: true }).first()).toHaveValue(
    'College enrolment certificate',
  )
  await expect(page.getByRole('combobox', { name: 'Requirement', exact: true }).last()).toHaveValue(
    'VERIFY',
  )
  await page
    .getByRole('combobox', { name: 'Requirement', exact: true })
    .first()
    .selectOption('REQUIRED')
  await page.getByLabel('Opens (IST)').fill('2026-01-01T09:30')
  await page.getByLabel('Accept PDF requests').check()
  await page.getByLabel(/I checked the latest/).check()
  await button(page, 'Save listing').click()
  await expect(page.getByText(/Shop edition · Shop dates/)).toBeVisible()
  await customer.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(customer.getByRole('heading', { name: 'Required documents' })).toBeVisible()
  await expect(customer.getByRole('heading', { name: 'Bring for verification' })).toBeVisible()
  await button(customer, 'Send documents').click()
  await customer
    .getByLabel('Choose documents')
    .setInputFiles(resolve('../backend/src/test/resources/documents/Resume.pdf'))
  await button(customer, 'Review PDF').click()
  await customer.getByLabel(/permission/).check()
  await button(customer, 'Send PDF to shop').click()
  await expect(customer).toHaveURL(/\/application/)
  await page.goto('/dashboard/applications')
  await expect(page.getByText('Assam Public Merit Scholarship', { exact: true })).toBeVisible()
  await fits(page)
})

test('an owner can check a notice and scanned page locally, with no automatic changes or uploads', async ({
  page,
  customer,
}) => {
  await customer.close()
  await page.goto('/dashboard/catalogue')
  await page.getByRole('searchbox', { name: 'Search catalogue' }).fill('MPOnline 9001')
  await button(page, 'Review notice').click()
  await page.getByText('Find document names in a notice PDF', { exact: true }).click()
  const requests: string[] = []
  page.on('request', (req) => {
    if (
      req.method() !== 'GET' ||
      (req.url().startsWith('http') && new URL(req.url()).origin !== new URL(page.url()).origin)
    )
      requests.push(req.url())
  })
  const upload = page.getByLabel('Official notice PDF')
  await upload.setInputFiles({
    name: 'broken.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('broken'),
  })
  await expect(page.getByRole('alert')).toContainText('Choose a PDF')
  const notice = await PDFDocument.create()
  notice
    .addPage()
    .drawText('Income certificate for eligible candidates only.', { x: 20, y: 450, size: 15 })
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1100
    canvas.height = 440
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 1100, 440)
    ctx.fillStyle = 'black'
    ctx.font = '60px Arial'
    ctx.fillText('Experience certificate', 35, 155)
    ctx.fillText('Recent photograph', 35, 280)
    return canvas.toDataURL()
  })
  const raster = await notice.embedPng(image)
  notice.addPage([1100, 440]).drawImage(raster, { x: 0, y: 0, width: 1100, height: 440 })
  await upload.setInputFiles({
    name: 'official.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await notice.save()),
  })
  await expect(page.getByText(/Page 1 · Income certificate/)).toBeVisible()
  const name = page.getByLabel('Document name', { exact: true })
  await expect(name).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Scanned page' })).toHaveValue('2')
  await button(page, 'Read scanned page').click()
  await expect(page.getByText(/Page 2 · .*certificate/i).first()).toBeVisible({ timeout: 25000 })
  await expect(name).toHaveCount(0)
  await page.getByRole('checkbox', { name: /Income certificate/ }).check()
  await button(page, 'Add selected documents (1)').click()
  await expect(name).toHaveCount(1)
  await expect(name).toHaveValue('Income certificate')
  await expect(page.getByRole('combobox', { name: 'Requirement', exact: true })).toHaveValue(
    'VERIFY',
  )
  await expect(page.getByLabel('Accept PDF requests')).not.toBeChecked()
  await fits(page)
  expect(requests).toEqual([])
})

test('a withdrawal discovered on open also removes the stale result when returning to search', async ({
  customer,
  page,
}) => {
  await customer.goto(customer.url().replace(/order$/, 'forms'))
  await search(customer).fill('MMVY')
  const card = customer.getByRole('link', { name: /Medhavi/ })
  await expect(card).toBeVisible()
  await page.goto('/dashboard/catalogue')
  await page.getByPlaceholder('Search catalogue').fill('Medhavi')
  await button(page, 'Edit listing').click()
  await page.getByLabel('Publish at this shop').uncheck()
  await button(page, 'Save listing').click()
  await expect(page.getByText('Hidden · Shop edition')).toBeVisible()
  await card.click()
  await expect(customer.getByText(/listing is unavailable/)).toBeVisible()
  await customer.getByRole('link', { name: 'All forms' }).click()
  await expect(search(customer)).toHaveValue('MMVY')
  await expect(customer.getByText(/No matches/)).toBeVisible()
})

test('withdrawn forms lose upload access but customers can still save their prepared PDF', async ({
  customer,
  page,
}) => {
  const path = customer.url().replace(/order$/, 'forms')
  await customer.goto(path + '?form=mp-mmvy')
  await button(customer, 'Send documents').click()
  await customer
    .getByLabel('Choose documents')
    .setInputFiles(resolve('../backend/src/test/resources/documents/Resume.pdf'))
  await button(customer, 'Review PDF').click()
  await customer.getByLabel(/permission/).check()
  await expect(button(customer, 'Send PDF to shop')).toBeEnabled()
  await button(customer, 'Bring to shop').click()
  await page.goto('/dashboard/catalogue')
  await page.getByPlaceholder('Search catalogue').fill('Medhavi')
  await button(page, 'Edit listing').click()
  await page.getByLabel('Publish at this shop').uncheck()
  await button(page, 'Save listing').click()
  await expect(page.getByText('Hidden · Shop edition')).toBeVisible()
  await customer.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(customer.getByText(/no longer available/)).toBeVisible()
  await button(customer, 'Return to PDF').click()
  await expect(button(customer, 'Send PDF to shop')).toBeDisabled()
  await expect(customer.getByRole('link', { name: 'Save PDF' })).toBeVisible()
  await customer.reload()
  await expect(customer.getByText(/listing is unavailable/)).toBeVisible()
  await expect(button(customer, 'Send documents')).toHaveCount(0)
  await customer.getByRole('link', { name: 'All forms' }).click()
  await search(customer).fill('MMVY')
  await expect(customer.getByText(/No matches/)).toBeVisible()
})
