import { expect } from '@playwright/test'
import { attach, openOrder, shopNav, submit, test } from './shop'

test('owners can see the local budgets without access to a deployment-wide shutdown', async ({
  page,
  customer,
}) => {
  await expect(customer.getByRole('button', { name: 'Review order' })).toBeDisabled()
  await shopNav(page, 'Settings')
  await page.getByRole('link', { name: 'Storage', exact: true }).click()
  const panel = page.getByRole('region', { name: 'Storage usage' })
  await expect(panel).toContainText('Local storage')
  await expect(panel.getByRole('progressbar')).toHaveCount(3)
  await expect(panel).toContainText('10 GB')
  await expect(panel).toContainText('10,00,000')
  await expect(panel).toContainText('1,00,00,000')
  await expect(panel.getByRole('button', { name: 'Pause all uploads' })).toHaveCount(0)
  await expect(panel).toContainText('New uploads pause at 80%')
  await expect(page.locator('.storage-warning')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Refresh storage usage' }).click()
  await expect(panel.getByRole('button', { name: 'Refresh storage usage' })).toBeEnabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
})

test('storage warnings preserve all queue cards and block print only at the read limit', async ({
  page,
  customer,
}) => {
  await attach(customer, 'Poster.png')
  const code = await submit(customer)
  let usage = 60
  // Only replace the reported usage. The order, queue and auth use the real API.
  await page.route('**/api/shop/storage', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    data.classB.percent = usage
    data.provider = 'R2'
    data.uploadsPaused = usage >= 80
    data.readsPaused = usage >= 90
    await route.fulfill({ response, json: data })
  })
  await page.reload()
  const warning = page.locator('.storage-warning')
  await expect(warning).toContainText('60%')
  await expect(page.locator('.live')).toHaveText('Live')
  await expect(page.locator('.panels button')).toHaveCount(3)
  usage = 80
  await page.reload()
  await expect(warning).toContainText('80%')
  await expect(warning).toContainText('New uploads are paused')
  await expect(page.locator('.live')).toHaveText('Paused')
  await expect(page.locator('.panels button')).toHaveCount(3)
  await warning.getByRole('link', { name: 'View usage' }).click()
  const panel = page.getByRole('region', { name: 'Storage usage' })
  await expect(panel).toContainText('Cloudflare R2')
  await expect(panel).toContainText('Other apps on this account')
  await expect(panel.getByRole('progressbar', { name: /Class B/ })).toHaveAttribute('value', '80')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
  await page.getByRole('link', { name: /^(?:Print orders|Orders)(?: \d+)?$/ }).click()
  await openOrder(page, code)
  const print = page.getByRole('button', { name: 'Print Poster.png' })
  await expect(print).toBeEnabled()
  usage = 90
  await page.reload()
  await expect(warning).toContainText('Uploads and printing are paused')
  await expect(print).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Accept order' })).toBeEnabled()
  usage = 0
  await page.reload()
  await expect(print).toBeEnabled()
  await expect(warning).toHaveCount(0)
})

test('a temporary pause preserves customer selections and hides internal usage', async ({
  customer,
}) => {
  await attach(customer, 'Poster.png')
  await customer.getByRole('button', { name: 'Review order' }).click()
  let paused = true
  await customer.route('**/api/public/shops/*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), uploadsPaused: paused } })
  })
  await customer.route(
    '**/api/public/shops/*/jobs',
    (route) =>
      route.fulfill({
        status: 429,
        json: { message: 'New uploads are temporarily unavailable. Please try again later.' },
      }),
    { times: 1 },
  )
  await customer.getByRole('button', { name: 'Send print request' }).click()
  await expect(customer.getByRole('heading', { name: 'New orders are paused' })).toBeVisible()
  await expect(customer.getByRole('button', { name: 'Retry upload' })).toBeDisabled()
  await expect(customer.getByText(/Cloudflare|Class A|Class B|80%/)).toHaveCount(0)
  await expect(customer.getByText('Poster.png')).toBeVisible()
  paused = false
  await customer.getByRole('button', { name: 'Check again' }).click()
  await customer.getByRole('button', { name: 'Retry upload' }).click()
  await expect(customer.locator('.ticket-code')).toBeVisible()
})

test('expired orders display their actual timeline and no pickup or print action', async ({
  page,
  customer,
}) => {
  await attach(customer, 'Poster.png')
  await openOrder(page, await submit(customer))
  for (const [screen, pattern] of [
    [customer, '**/api/public/track/*'],
    [page, '**/api/shop/jobs/*'],
  ] as const) {
    await screen.route(pattern, async (route) => {
      const response = await route.fetch()
      const data = await response.json()
      data.status = 'EXPIRED'
      data.events.push({ status: 'EXPIRED', at: data.expiresAt })
      delete data.expiresAt
      await route.fulfill({ response, json: data })
    })
    await screen.reload()
    await expect(screen.locator('.timeline li > div')).toHaveText(['Submitted', 'Expired'])
    await expect(screen.getByText(/2 hours/)).toBeVisible()
    await expect(screen.getByText(/scheduled for deletion when the order expired/)).toBeVisible()
    await expect(
      screen.getByRole('button', { name: /Print Poster|Mark collected|Accept order|Cancel order/ }),
    ).toHaveCount(0)
    await expect(screen.getByText(/Pickup closes on|Order expires on/)).toHaveCount(0)
  }
})

test('an administrator confirms a global pause and can remove it without bypassing limits', async ({
  page,
  customer,
}) => {
  await expect(customer.getByRole('button', { name: 'Review order' })).toBeVisible()
  let manual = false
  let automatic = false
  let changes = 0
  const state = () => ({
    bytes: { used: 2500000000, percent: 25, limit: 10000000000 },
    classA: { used: automatic ? 800000 : 15, percent: automatic ? 80 : 0, limit: 1000000 },
    classB: { used: 57, percent: 0, limit: 10000000 },
    resetsAt: '2028-01-01T00:00:00Z',
    provider: 'R2',
    canManage: true,
    manualPause: manual,
    configuredPause: false,
    uploadsPaused: manual || automatic,
    readsPaused: false,
  })
  await page.route('**/api/shop/storage', (route) => route.fulfill({ json: state() }))
  await page.route('**/api/shop/storage/pause', (route) => {
    expect(route.request().method()).toBe('PUT')
    expect(Boolean(route.request().headers()['x-csrf-token'])).toBeTruthy()
    changes++
    manual = route.request().postDataJSON().paused
    return route.fulfill({ json: state() })
  })
  await page.goto('/dashboard/settings#storage')
  const panel = page.getByRole('region', { name: 'Storage usage' })
  await expect(panel).toContainText('2.5 GB of 10 GB')
  const pause = panel.getByRole('button', { name: 'Pause all uploads' })
  const dialog = page.getByRole('dialog')
  await pause.click()
  await dialog.getByRole('button', { name: 'Go back' }).click()
  expect(changes).toBe(0)
  await pause.click()
  await dialog.getByRole('button', { name: 'Pause all uploads' }).click()
  await expect(page.locator('.storage-warning')).toContainText('New uploads are paused')
  expect(changes).toBe(1)
  automatic = true
  await panel.getByRole('button', { name: 'Remove manual pause' }).click()
  await dialog.getByRole('button', { name: 'Remove manual pause' }).click()
  await expect(pause).toBeVisible()
  await expect(page.locator('.storage-warning')).toContainText('80%')
  expect(changes).toBe(2)
})
