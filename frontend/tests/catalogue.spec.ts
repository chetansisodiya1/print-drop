import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { test } from './shop'

test('shop edition can hide and restore a listing for this shop', async ({ page, customer }) => {
  await page.goto('/dashboard/catalogue')
  await page.getByPlaceholder('Search catalogue').fill('Medhavi')
  await page.getByRole('button', { name: 'Edit listing' }).click()
  await page.getByLabel('Publish at this shop').uncheck()
  await page.getByRole('button', { name: 'Save listing' }).click()
  await expect(page.getByText('Hidden · Shop edition')).toBeVisible()
  await customer.goto(customer.url().replace(/order$/, 'forms'))
  const search = customer.getByRole('searchbox', { name: 'Search forms' })
  await search.fill('Medhavi')
  await expect(customer.getByText(/No matches/)).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Reset listing' }).click()
  await expect(page.getByText('OPEN · Default')).toBeVisible()
  await customer.reload()
  await expect(customer.getByRole('heading', { name: /Medhavi/ })).toBeVisible()
  await search.fill('MMVY 878')
  await expect(customer.getByRole('heading', { name: /Medhavi/ })).toBeVisible()
  await expect(customer.locator('.form-results li')).toHaveCount(1)
})
test('owner grants and removes staff access', async ({ page, customer }) => {
  await customer.close()
  await page.goto('/dashboard/services')
  await page.getByRole('link', { name: 'Payments & team' }).click()
  const account = randomUUID()
  await page.getByLabel('Chetqn account ID').fill(account)
  await page.getByRole('button', { name: 'Add staff' }).click()
  await expect(page.getByText(account)).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Remove staff' }).click()
  await expect(page.getByText(account)).toHaveCount(0)
})
test('OCR needs consent and uses only local resources', async ({ page, customer }) => {
  await customer.close()
  await page.goto('/dashboard/tools')
  await page.getByRole('button', { name: 'Auto Form Fill', exact: true }).click()
  const external: string[] = []
  page.on('request', (r) => {
    if (r.url().startsWith('http') && new URL(r.url()).origin !== new URL(page.url()).origin)
      external.push(new URL(r.url()).origin)
  })
  const data = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1000
    c.height = 260
    const ctx = c.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 1000, 260)
    ctx.fillStyle = 'black'
    ctx.font = '54px Arial'
    ctx.fillText('Name: Sample Applicant', 40, 86)
    ctx.fillText('Date: 12/05/1999', 40, 180)
    return c.toDataURL().split(',')[1]
  })
  await page.locator('input[aria-label="Choose document"]').setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data, 'base64'),
  })

  const read = page.getByRole('button', { name: 'Read this page' })
  await expect(read).toBeDisabled()
  await page.getByLabel(/applicant agrees/).check()
  await read.click()
  await expect(page.locator('textarea')).toHaveValue(/Sample Applicant/i, { timeout: 25000 })
  await page.getByRole('button', { name: 'All tools' }).click()
  await page.getByRole('button', { name: 'Mismatch Detection', exact: true }).click()
  for (const name of ['Sample Applicant', 'Another Applicant']) {
    await page.locator('input[aria-label="Choose document"]').setInputFiles({
      name: 'test.png',
      mimeType: 'image/png',
      buffer: Buffer.from(data, 'base64'),
    })
    await page.getByLabel(/applicant agrees/).check()
    await read.click()
    await page.getByLabel('Full name').fill(name)
    await page.getByLabel('Date of birth').fill('12/05/1999')
    if (name === 'Sample Applicant')
      await page.getByRole('button', { name: 'Continue to second document' }).click()
  }
  await expect(page.getByText('Mismatch', { exact: true })).toBeVisible()
  await expect(page.getByText('Match', { exact: true })).toBeVisible()
  expect(external).toEqual([])
})
