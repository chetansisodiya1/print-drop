import { expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { test } from './shop'

const file = (name: string) => resolve('../backend/src/test/resources/documents', name)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const forms = (page: Page) => page.url().replace(/order$/, 'forms')
async function fits(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1)
}
async function savedPdf(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Save PDF' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('Documents.pdf')
  return readFile(await download.path())
}

test('both shop services keep the complete illustrations inside equal cards', async ({
  customer,
}) => {
  await customer.goto(customer.url().replace(/\/order$/, ''))
  const cards = customer.locator('.shop-services article')
  await expect(cards).toHaveCount(2)
  await customer.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      Array.from(document.querySelectorAll<HTMLImageElement>('.shop-services img'), (image) =>
        image.decode(),
      ),
    )
  })
  for (const width of [300, 320, 360, 390, 430, 768, 820, 844, 1280]) {
    await customer.setViewportSize({ width, height: width === 844 ? 390 : 800 })
    const sizes = await cards.evaluateAll((items) =>
      items.map((card) => {
        const box = card.getBoundingClientRect()
        const art = card.querySelector('img')!.getBoundingClientRect()
        return {
          width: box.width,
          height: box.height,
          margin: Math.min(
            art.left - box.left,
            box.right - art.right,
            art.top - box.top,
            box.bottom - art.bottom,
          ),
          artWidth: art.width,
        }
      }),
    )
    const [print, forms] = sizes
    expect(Math.abs(print.width - forms.width), 'Card widths at ' + width).toBeLessThan(1)
    expect(Math.abs(print.height - forms.height), 'Card heights at ' + width).toBeLessThan(1)
    for (const card of sizes) {
      expect(card.artWidth).toBeGreaterThan(0)
      expect(card.margin, 'Uncropped artwork at ' + width).toBeGreaterThan(0)
    }
    await fits(customer)
  }
})

test('the shop home fits a laptop browser with room below the file and payment details', async ({
  customer,
}) => {
  await customer.goto(customer.url().replace(/\/order$/, ''))
  const benefits = customer.locator('.shop-benefits')
  await expect(benefits).toBeVisible()
  await customer.evaluate(() => document.fonts.ready)
  // The usable browser area excludes the tabs, address bar and desktop dock.
  for (const [width, height] of [
    [1024, 576],
    [1280, 512],
    [1366, 650],
    [1470, 768],
    [1440, 900],
  ]) {
    await customer.setViewportSize({ width, height })
    const layout = await benefits.evaluate((row) => ({
      scroll: document.documentElement.scrollHeight - innerHeight,
      spaceBelow: innerHeight - row.getBoundingClientRect().bottom,
    }))
    expect(layout.scroll, 'Page overflow at ' + width + '×' + height).toBeLessThanOrEqual(1)
    expect(layout.spaceBelow, 'Bottom spacing at ' + width + '×' + height).toBeGreaterThan(12)
  }
})

test('one shop link, searchable vacancies, conditional checklist and an offline visit without uploading', async ({
  customer,
  page,
}) => {
  const mutations: string[] = []
  customer.on('request', (r) => {
    if (['POST', 'PUT', 'PATCH'].includes(r.method())) mutations.push(new URL(r.url()).pathname)
  })
  await customer.goto(customer.url().replace(/\/order$/, ''))
  const print = customer.getByRole('link', { name: 'Print Documents' })
  const online = customer.getByRole('link', { name: 'Online Form Filling' })
  await expect(online).toBeVisible()
  const first = (await print.locator('..').locator('..').boundingBox())!
  const second = (await online.locator('..').boundingBox())!
  const gap =
    customer.viewportSize()!.width >= 820
      ? second.x - first.x - first.width
      : second.y - first.y - first.height
  expect(gap).toBeGreaterThanOrEqual(12)
  await online.click()
  const search = customer.getByRole('searchbox', { name: 'Search forms' })
  const entries = customer.getByRole('list', { name: 'Forms and vacancies' })
  await expect(search).toBeVisible()
  await expect(customer.getByRole('combobox')).toHaveCount(0)
  await button(customer, 'Vacancies').click()
  await search.fill('UPSC departmental')
  await expect(entries.getByRole('link')).toHaveCount(1)
  await entries.getByRole('link', { name: /Deputy Superintendent/ }).click()
  await expect(customer.getByText('Signature sheet', { exact: true })).toBeVisible()
  await expect(customer.getByText('Bring for verification')).toBeVisible()
  await expect(customer.getByRole('link', { name: 'Application portal' })).toHaveAttribute(
    'href',
    /^https:\/\//,
  )
  await customer.getByRole('link', { name: 'All forms' }).click()
  await expect(search).toHaveValue('UPSC departmental')
  await search.fill('mpidc junior')
  await entries.getByRole('link', { name: /Junior Engineer/ }).click()
  await expect(customer.getByRole('link', { name: 'Application form' })).toHaveAttribute(
    'href',
    /#page=10$/,
  )
  await expect(customer.getByText(/Civil or electrical engineering diploma/)).toBeVisible()
  await expect(button(customer, 'Send documents')).toHaveCount(0)
  await customer.getByRole('link', { name: 'All forms' }).click()
  await search.clear()
  await button(customer, 'Filter forms').click()
  await customer.getByRole('combobox', { name: 'Area' }).selectOption('MP')
  await customer.getByRole('combobox', { name: 'Availability' }).selectOption('CLOSED')
  await button(customer, 'Apply filters').click()
  await expect(entries.getByText('Staff Nurse', { exact: true })).toBeVisible()
  await entries.getByRole('link', { name: /Staff Nurse/ }).click()
  await expect(customer.getByText(/Applications are closed/)).toBeVisible()
  await expect(button(customer, 'Send documents')).toHaveCount(0)
  await customer.getByRole('link', { name: 'All forms' }).click()
  await button(customer, 'Clear filters').click()
  await expect(button(customer, 'Other forms')).toHaveCount(0)
  await button(customer, 'Scholarships').click()
  await search.fill('मेधावी')
  await entries.getByRole('link', { name: /Medhavi/ }).click()
  await expect(customer.getByText('Class 12 marksheet', { exact: true })).toBeVisible()
  await expect(button(customer, 'Send documents')).toBeVisible()
  await customer.getByRole('link', { name: 'All forms' }).click()
  await button(customer, 'All').click()
  await search.fill('fresh passport')
  await expect(customer.getByText(/No matches/)).toBeVisible()
  // Preserve previously shared checklists, even after narrowing discovery.
  const legacy = new URL(customer.url()).pathname + '?form='
  await customer.goto(legacy + 'passport-fresh')
  await expect(customer.getByText('If applicable', { exact: true })).toBeVisible()
  await expect(customer.getByText(/Non-ECR claim/)).toBeVisible()
  await expect(customer.locator('input:not([type="checkbox"]),textarea,select')).toHaveCount(0)
  await customer.getByText('Proof of present address', { exact: true }).click()
  await expect(customer.getByRole('checkbox', { name: 'Proof of present address' })).toBeChecked()
  await button(customer, 'Bring to shop').click()
  await expect(customer.locator('.visit-info')).toContainText('12 Station Road, Delhi')
  await customer.evaluate(() => {
    window.print = () => {
      document.body.dataset.printed = 'true'
    }
  })
  await button(customer, 'Print or save checklist').click()
  await expect(customer.locator('body')).toHaveAttribute('data-printed', 'true')
  await customer.emulateMedia({ media: 'print' })
  await expect(customer.locator('.visit-print')).toBeVisible()
  await expect(customer.getByText('Proof of present address', { exact: true })).toBeVisible()
  await expect(button(customer, 'Send documents')).toBeHidden()
  await customer.emulateMedia({ media: 'screen' })
  await fits(customer)
  await customer.goto(legacy + 'mp-residence')
  await expect(customer.getByRole('link', { name: /Open blank form/ })).toHaveAttribute(
    'href',
    /mpedistrict\.gov\.in\/static\/docs\/Domicile/,
  )
  await expect(button(customer, 'Send documents')).toBeVisible()
  await customer.goto(legacy + 'mp-caste-obc')
  await expect(customer.getByText('Income evidence', { exact: true })).toBeVisible()
  await expect(customer.getByRole('link', { name: /Open blank form/ })).toHaveCount(2)
  await customer.goto(legacy + 'mp-ladli')
  await expect(customer.getByText(/Guidance only/)).toBeVisible()
  await expect(button(customer, 'Send documents')).toHaveCount(0)
  await page.goto('/dashboard/applications')
  await expect(page.getByText('No applications yet')).toBeVisible()
  expect(mutations).toEqual([])
})

test('each vacancy opens its own checklist, including at narrow phone widths', async ({
  customer,
}) => {
  await customer.setViewportSize({ width: 320, height: 650 })
  await customer.goto(forms(customer))
  const search = customer.getByRole('searchbox', { name: 'Search forms' })
  const vacancies = customer.getByRole('list', { name: 'Forms and vacancies' })
  await button(customer, 'Vacancies').click()
  await search.fill('mprdc 293')
  await expect(vacancies.getByRole('link')).toHaveCount(5)
  await fits(customer)
  await vacancies.getByRole('heading', { name: 'Manager · Electrical', exact: true }).click()
  await expect(customer.getByText('GATE EE registration number and scorecard')).toBeVisible()
  await expect(customer.getByText('GATE CE registration number and scorecard')).toHaveCount(0)
  await expect(customer.getByRole('link', { name: 'Official notice' })).toHaveAttribute(
    'href',
    /iforms\.mponline\.gov\.in\/Form\/ViewDocs\?rt=RuleBooks\/293$/,
  )
  await expect(customer.getByRole('heading', { name: 'Bring for verification' })).toBeVisible()
  await fits(customer)
  await customer.goBack()
  await expect(search).toHaveValue('mprdc 293')
  await search.fill('कंप्यूटर तकनीशियन')
  await vacancies.getByRole('heading', { name: 'Computer Technician' }).click()
  await expect(
    customer.getByText('Computer hardware and networking experience certificates'),
  ).toBeVisible()
  await expect(customer.getByText(/GATE EE registration/)).toHaveCount(0)
  await customer.getByRole('link', { name: 'All forms' }).click()
  await search.fill('UPSC CDS')
  await expect(vacancies.getByRole('link')).toHaveCount(5)
  await vacancies.getByRole('link', { name: /Air Force Academy/ }).click()
  await expect(customer.locator('.fa-deadline time')).toHaveAttribute(
    'datetime',
    '2026-12-24T12:30:00Z',
  )
  await expect(button(customer, 'Send documents')).toHaveCount(0)
  await fits(customer)
})

test('review is local, edits are reversible and a retry after a lost receipt delivers only one PDF', async ({
  customer,
  page,
}) => {
  const uploads: object[] = []
  const submissions: string[] = []
  const keys: string[] = []
  customer.on('request', (r) => {
    if (r.method() !== 'POST') return
    if (r.url().includes('/api/public/assets/shops/')) uploads.push(r.postDataJSON())
    if (r.url().endsWith('/applications/pdf')) {
      submissions.push(r.postData()!)
      keys.push(r.headers()['idempotency-key'])
    }
  })
  await customer.goto(forms(customer) + '?form=mp-old-age')
  await button(customer, 'Send documents').click()
  const choose = customer.getByLabel('Choose documents')
  await choose.setInputFiles({
    name: 'fake.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('not an image'),
  })
  await expect(customer.getByRole('alert')).toContainText('Choose a valid')
  await expect(button(customer, 'Review PDF')).toBeDisabled()
  await choose.setInputFiles(file('Resume.pdf'))
  await button(customer, 'Review PDF').click()
  expect((await savedPdf(customer)).equals(await readFile(file('Resume.pdf')))).toBe(true)
  await button(customer, 'Edit files').click()
  await choose.setInputFiles([file('Project.pdf'), file('Poster.png')])
  await button(customer, 'Remove Resume.pdf').click()
  await button(customer, 'Move Poster.png up').click()
  await expect(customer.getByText('2 files · 6 pages in one PDF')).toBeVisible()
  await button(customer, 'Bring to shop').click()
  await expect(customer.getByText('2 files · 6 pages in one PDF')).toBeHidden()
  await button(customer, 'Send documents').click()
  await expect(customer.locator('.bundle-name b').first()).toHaveText('Poster.png')
  await fits(customer)
  await button(customer, 'Review PDF').click()
  const result = await PDFDocument.load(await savedPdf(customer))
  expect(result.getPageCount()).toBe(6)
  const project = await PDFDocument.load(await readFile(file('Project.pdf')))
  expect(
    result
      .getPages()
      .slice(1)
      .map((p) => p.getSize()),
  ).toEqual(project.getPages().map((p) => p.getSize()))
  expect(uploads).toEqual([])
  expect(submissions).toEqual([])
  const send = button(customer, 'Send PDF to shop')
  await expect(send).toBeDisabled()
  await customer.getByLabel(/permission/).check()
  await customer.route(
    '**/applications/pdf',
    async (route) => {
      const response = await route.fetch()
      expect(response.ok()).toBeTruthy()
      await route.fulfill({ status: 503 })
    },
    { times: 1 },
  )
  await send.click()
  await expect(customer.getByRole('alert')).toBeVisible()
  await send.click()
  await expect(customer.locator('.jobcode')).toHaveText(/^FA-/)
  expect(uploads).toEqual([
    {
      purpose: 'FORM',
      file: expect.objectContaining({
        name: 'Documents.pdf',
        pageCount: 6,
        contentType: 'application/pdf',
      }),
    },
  ])
  expect(submissions).toHaveLength(2)
  expect(submissions[1]).toBe(submissions[0])
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).toBe(keys[0])
  expect(Object.keys(JSON.parse(submissions[0])).sort()).toEqual([
    'consent',
    'formId',
    'pdf',
    'portalPaid',
    'pricingVersion',
    'version',
  ])
  await page.goto('/dashboard/applications')
  await expect(page.locator('.applications-list li')).toHaveCount(1)
  await expect(page.locator('.applications-list li')).toContainText('1 file')
})
