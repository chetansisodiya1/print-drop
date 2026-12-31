import { expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { attach, openOrder, submit, test } from './shop'

const settings = '/dashboard/settings/services'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const prices = (page: Page) => page.getByLabel('Rate ₹', { exact: true })
const publish = (page: Page) => page.getByLabel('Publish prices')
async function fillPaper(page: Page, paper: string, price: string) {
  await button(page, paper).click()
  await expect(prices(page)).toHaveCount(4)
  for (const input of await prices(page).all()) await input.fill(price)
}
async function save(page: Page, label = 'Save services') {
  const updated = page.waitForResponse(
    (r) => r.url().endsWith('/api/shop/services') && r.request().method() === 'PUT',
  )
  await button(page, label).click()
  expect((await updated).ok()).toBe(true)
  await expect(button(page, 'Save services')).toBeEnabled()
}
async function checkPrice(customer: Page, total: string) {
  const review = customer.getByRole('button', { name: /^Review order/ })
  await expect(review).toBeEnabled()
  await expect(review).toHaveAccessibleName('Review order ' + total)
  for (const state of ['normal', 'hover', 'focus']) {
    if (state === 'hover') await review.hover()
    if (state === 'focus') {
      await customer.mouse.move(1, 1)
      await review.focus()
    }
    const contrast = await review.evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((animation) => animation.finished.catch(() => {})))
      const luminance = (colour: string) => {
        const [r, g, b] = colour
          .match(/\d+/g)!
          .map(Number)
          .map((n) => n / 255)
          .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const a = luminance(getComputedStyle(el.querySelector('b')!).color)
      const b = luminance(getComputedStyle(el).backgroundColor)
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    })
    expect(contrast, state).toBeGreaterThanOrEqual(4.5)
  }
}

test('a pause keeps paid rates, tiers, extras and the accepted payment amount', async ({
  page,
  customer,
}) => {
  await page.goto(settings)
  await publish(page).check()
  await fillPaper(page, 'A3', '7.50')
  await fillPaper(page, 'A4', '7.50')
  await expect(page.getByLabel('From copies').first()).toHaveJSProperty('readOnly', true)
  await page.getByText('Add tier', { exact: true }).first().click()
  await page.getByLabel('From copies').last().fill('5')
  await prices(page).last().fill('4')
  await page.getByLabel('Offer urgent printing').check()
  await page.getByLabel('Urgent fee ₹').fill('12')
  await page.getByLabel('Spiral binding', { exact: true }).check()
  await page.getByLabel('Spiral binding ₹').fill('25')
  await save(page)
  for (const persist of [false, true]) {
    await publish(page).uncheck()
    if (persist) {
      await button(page, 'Save services').click()
      await save(page, 'Pause prices')
      await page.reload()
      await expect(publish(page)).not.toBeChecked()
      await customer.reload()
      await attach(customer, 'Project.pdf')
      await expect(button(customer, 'Review order')).toBeEnabled()
      await expect(customer.getByLabel(/Urgent printing/)).toHaveCount(0)
    }
    await publish(page).check()
    await expect(prices(page).first()).toHaveValue('7.5')
    await expect(prices(page).last()).toHaveValue('4')
    await expect(page.getByLabel('From copies').last()).toHaveValue('5')
    await expect(page.getByLabel('Urgent fee ₹')).toHaveValue('12')
    await expect(page.getByLabel('Spiral binding ₹')).toHaveValue('25')
    await save(page)
  }
  await customer.reload()
  await attach(customer, 'Project.pdf')
  await checkPrice(customer, '₹37.50')
  const code = await submit(customer)
  await page.goto('/dashboard')
  await openOrder(page, code)
  await button(page, 'Accept order').click()
  await expect(page.locator('.total-due')).toHaveText('₹37.50')
  await customer.reload()
  await expect(customer.locator('.total-due')).toHaveText('₹37.50')
})

test('unfilled paper rates block publishing even from payments, and free printing needs consent', async ({
  page,
  customer,
}) => {
  await page.goto(settings)
  await publish(page).check()
  await fillPaper(page, 'A4', '5')
  await page.getByRole('link', { name: 'Payments & team' }).click()
  await button(page, 'Save services').click()
  await expect(page.getByRole('alert')).toContainText('A3')
  await expect(prices(page).first()).toHaveValue('')
  await fillPaper(page, 'A3', '0')
  await button(page, 'Save services').click()
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(4)
  await button(page, 'Keep editing').click()
  await customer.reload()
  await attach(customer, 'Project.pdf')
  await expect(button(customer, 'Review order')).toBeEnabled()
  await button(page, 'Save services').click()
  await save(page, 'Publish free rates')
  await customer.reload()
  await attach(customer, 'Project.pdf', 'Poster.png')
  await checkPrice(customer, '₹30')
  await button(customer, 'A3').first().click()
  await expect(customer.getByRole('button', { name: /^Review order/ })).toContainText('₹5')
})

test('rate, UPI and QR drafts survive tab changes, warn on leaving and resist background refresh', async ({
  page,
  customer,
}) => {
  await customer.close()
  await page.goto(settings)
  const link = (name: string) => page.getByRole('link', { name, exact: true })
  await publish(page).check()
  await prices(page).first().fill('15')
  await link('Payments & team').click()
  await page.getByLabel('UPI ID').fill('draft@bank')
  await page
    .getByLabel(/Payment QR/)
    .setInputFiles(resolve('../backend/src/test/resources/documents/Poster.png'))
  await link('Shop profile').click()
  await button(page, 'Stay here').click()
  await expect(page.getByLabel('UPI ID')).toHaveValue('draft@bank')
  await link('Print rates').click()
  await expect(prices(page).first()).toHaveValue('15')
  await link('Payments & team').click()
  await expect(page.getByText(/Selected · Poster.png/)).toBeVisible()
  const tab = await page.context().newPage()
  await tab.goto(settings + '#payments')
  await tab.getByLabel('UPI ID').fill('saved@bank')
  await save(tab)
  await tab.close()
  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByLabel('UPI ID')).toHaveValue('draft@bank')
  await expect(button(page, 'Save services')).toBeDisabled()
  await button(page, 'Discard edits and reload').click()
  await expect(page.getByLabel('UPI ID')).toHaveValue('saved@bank')
  await page.getByLabel('UPI ID').fill('second@bank')
  await link('Shop profile').click()
  await button(page, 'Discard and leave').click()
  await link('Payments & team').click()
  await expect(page.getByLabel('UPI ID')).toHaveValue('saved@bank')
})
