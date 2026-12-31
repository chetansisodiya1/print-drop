import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { expect, test as base, type Page } from '@playwright/test'

export const signedDocument = /\/documents\/[a-f0-9-]+\?/

// The owner and walk-in customer use independent cookie jars.
export const test = base.extend<{ customer: Page }>({
  customer: async ({ page, browser, baseURL }, use) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Continue with Chetqn Auth' }).click()
    await expect(page).toHaveURL('/setup')
    await page
      .getByRole('textbox', { name: 'Shop name' })
      .fill('Print ' + randomUUID().slice(0, 12))
    await page.getByRole('textbox', { name: 'Address', exact: true }).fill('12 Station Road, Delhi')
    await page.getByRole('button', { name: 'A3', exact: true }).click()
    await page.getByRole('switch', { name: 'Double-sided printing' }).click()
    await page.getByRole('button', { name: 'Create shop' }).click()
    await expect(page).toHaveURL('/dashboard/settings')
    await page.getByRole('link', { name: /^(?:Print orders|Orders)(?: \d+)?$/ }).click()
    await expect(page.getByRole('heading', { name: 'No orders here yet' })).toBeVisible()
    const link = await page.getByRole('link', { name: 'View shop page' }).getAttribute('href')
    expect(link).toMatch(/^\/shop\/print-/)
    const customer = await browser.newPage({ baseURL, viewport: page.viewportSize() })
    try {
      await customer.goto(link!)
      await customer.getByRole('link', { name: 'Print Documents' }).click()
      await use(customer)
    } finally {
      await customer.close()
    }
  },
})

export async function attach(customer: Page, ...files: string[]) {
  await customer
    .locator('input[type=file]')
    .setInputFiles(files.map((file) => resolve('../backend/src/test/resources/documents', file)))
  await expect(customer.locator('.file-card')).toHaveCount(files.length)
}

export async function submit(customer: Page) {
  await customer.getByRole('button', { name: 'Review order' }).click()
  await customer.getByRole('button', { name: 'Send print request' }).click()
  await expect(customer.locator('.ticket-code')).toBeVisible()
  return customer.locator('.ticket-code').innerText()
}

export async function openOrder(page: Page, code: string) {
  await page.getByRole('button', { name: 'Refresh orders' }).click()
  const order = page.getByRole('link', { name: 'Review & print · ' + code })
  await expect(order).toBeVisible()
  await expect(page.locator('.job-list > li')).toHaveCount(1)
  await order.click()
  await expect(page.getByRole('heading', { name: 'Order ' + code })).toBeVisible()
}

export async function shopNav(page: Page, name: string) {
  const item = page.getByRole('link', { name, exact: true })
  if (!(await item.isVisible()))
    await page.getByRole('button', { name: /^(More|Open navigation)$/ }).click()
  await item.click()
}
