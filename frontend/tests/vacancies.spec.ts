import { expect } from '@playwright/test'
import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { test } from './shop'

test('automatic notice stays read-only until the shop reviews the checklist', async ({
  page,
  customer,
}) => {
  await customer.goto(customer.url().replace(/order$/, 'forms'))
  await customer.getByRole('button', { name: 'Vacancies' }).click()
  const search = customer.getByRole('searchbox', { name: 'Search forms' })
  await search.fill('MPOnline 9001')
  const notice = customer.getByRole('link', { name: /District library recruitment/ })
  await expect(notice).toHaveCount(1)
  await expect(notice).toContainText('Notice only')
  await notice.click()
  await expect(customer.getByText(/checklist is awaiting review/)).toBeVisible()
  await expect(customer.getByRole('link', { name: 'Official notice' })).toHaveAttribute(
    'href',
    /RuleBooks\/9001$/,
  )
  await expect(customer.getByRole('button', { name: 'Send documents' })).toHaveCount(0)
  await expect(customer.getByRole('button', { name: 'Bring to shop' })).toHaveCount(0)
  await expect(customer.getByText('SarkariMap')).toHaveCount(0)

  await page.goto('/dashboard/catalogue')
  const status = page.locator('details').filter({ hasText: 'Automatic vacancy updates' })
  await status.locator('summary').click()
  await expect(status.getByRole('listitem').filter({ hasText: 'MPOnline' })).toContainText(
    'Checked',
  )
  await status.getByRole('button', { name: 'Discover vacancies' }).click()
  await expect(status.getByText('No additional vacancy leads available.')).toBeVisible()
  await status.locator('summary').click()
  await page.getByRole('button', { name: 'Review notices (3)' }).click()
  await page.getByRole('searchbox', { name: 'Search catalogue' }).fill('MPOnline 9001')
  await page.getByRole('button', { name: 'Review notice', exact: true }).click()
  await expect(page.getByText('District Library · MPOnline 9001')).toBeVisible()
  await expect(page.getByLabel('Listing ID')).toHaveCount(0)
  await expect(page.getByLabel('Department', { exact: true })).toBeHidden()
  await page.getByLabel('Post', { exact: true }).fill('Library Assistant')
  await expect(page.getByLabel('Accept PDF requests')).not.toBeChecked()
  await page.getByLabel('Accept PDF requests').check()
  const save = page.getByRole('button', { name: 'Save listing' })
  await expect(save).toBeDisabled()
  await page.getByRole('button', { name: 'Add document' }).click()
  await page.getByLabel('Document name', { exact: true }).fill('Library qualification certificate')
  await page.getByLabel(/I checked the latest official instructions/).check()
  await save.click()
  await expect(page.getByText('No matching listings.')).toBeVisible()
  await page.getByRole('button', { name: 'Show all listings' }).click()
  await page.getByRole('searchbox', { name: 'Search catalogue' }).fill('MPOnline 9001')
  await expect(page.getByText(/Shop edition · Automatic dates/)).toBeVisible()

  // The shop and customer are separate browser contexts, with no shared BroadcastChannel.
  await customer.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(customer.getByRole('heading', { name: 'Library Assistant' })).toBeVisible()
  await expect(customer.getByText('Library qualification certificate')).toBeVisible()
  await expect(customer.getByRole('button', { name: 'Send documents' })).toBeVisible()
  await customer.getByRole('link', { name: 'All forms' }).click()
  await expect(search).toHaveValue('MPOnline 9001')
  await expect(
    customer.getByRole('list', { name: 'Forms and vacancies' }).getByRole('link'),
  ).toHaveCount(1)
  for (const view of [page, customer]) {
    expect(
      await view.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1)
  }

  // A changed checklist must invalidate consent without throwing away a prepared PDF.
  await customer.getByRole('link', { name: /Library Assistant/ }).click()
  await customer.getByRole('button', { name: 'Send documents' }).click()
  const pdf = resolve('../backend/src/test/resources/documents/Resume.pdf')
  await customer.getByLabel('Choose documents').setInputFiles(pdf)
  await customer.getByRole('button', { name: 'Review PDF' }).click()
  await customer.getByLabel(/permission/).check()
  const send = customer.getByRole('button', { name: 'Send PDF to shop' })
  await expect(send).toBeEnabled()
  await page.getByRole('button', { name: 'Edit listing' }).click()
  await page.getByLabel('Document name', { exact: true }).fill('Library certificate with marks')
  await page.getByLabel(/I checked the latest official instructions/).check()
  await save.click()
  await expect(page.getByRole('heading', { name: 'Form catalogue' })).toBeVisible()
  await customer.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(customer.getByText('Library certificate with marks')).toBeVisible()
  await expect(customer.getByText(/Check the new requirements/)).toBeVisible()
  await expect(send).toBeDisabled()
  const [download] = await Promise.all([
    customer.waitForEvent('download'),
    customer.getByRole('link', { name: 'Save PDF' }).click(),
  ])
  expect(await readFile(await download.path())).toEqual(await readFile(pdf))
  await customer.getByRole('button', { name: 'Start again with updated details' }).click()
  await expect(customer.getByRole('button', { name: 'Review PDF' })).toBeDisabled()
})

test('an unchanged open catalogue revalidates with a small 304 and keeps the search', async ({
  customer,
}) => {
  await customer.clock.install()
  await customer.goto(customer.url().replace(/order$/, 'forms'))
  const search = customer.getByRole('searchbox', { name: 'Search forms' })
  await search.fill('MPOnline 9001')
  const next = customer.waitForResponse(
    (r) => r.url().endsWith('/forms/search') && r.request().resourceType() === 'fetch',
  )
  await customer.clock.fastForward(5 * 60_000 + 1000)
  const response = await next
  // WebKit's inspector reports a revalidated response as 200 even when fetch sees
  // the server's 304. Both engines must actually transfer zero response body bytes.
  await response.finished()
  expect((await response.request().sizes()).responseBodySize).toBe(0)
  expect(response.headers()['etag']).toBe(response.request().headers()['if-none-match'])
  expect(response.request().headers()['if-none-match']).toBeTruthy()
  await expect(search).toHaveValue('MPOnline 9001')
  await expect(customer.getByRole('link', { name: /District library recruitment/ })).toBeVisible()
  await expect(customer.getByRole('alert')).toHaveCount(0)
})
