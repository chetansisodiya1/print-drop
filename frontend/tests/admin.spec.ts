import { createHmac } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import jsQR from 'jsqr'
import { expect, type Page } from '@playwright/test'
import { attach, submit, test } from './shop'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

function otp(secret: string, offset = 0) {
  const bits = Array.from(secret, (c) =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'),
  ).join('')
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const step = Buffer.alloc(8)
  step.writeBigInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset))
  const mac = createHmac('sha1', key).update(step).digest()
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0')
}

async function layout(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1)
  if (process.env.PRINTDROP_ADMIN_SHOTS)
    await page.screenshot({
      path:
        process.env.PRINTDROP_ADMIN_SHOTS + '/' + test.info().project.name + '-' + name + '.png',
      fullPage: true,
      animations: 'disabled',
    })
}

async function section(page: Page, label: string) {
  const menu = button(page, 'Open admin menu')
  if (await menu.isVisible()) await menu.click()
  await page
    .getByRole('navigation', { name: 'Admin navigation' })
    .getByRole('link', { name: label, exact: true })
    .click()
  await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible()
}

async function enroll(page: Page, offset = 0) {
  await expect(button(page, 'Set up authenticator')).toBeVisible()
  await layout(page, 'setup')
  await button(page, 'Set up authenticator').click()
  await expect(page.locator('.ad-qr svg')).toBeVisible()
  await page.locator('.ad-manual summary').click()
  const secret = await page.locator('.ad-manual code').innerText()
  const pixels = await page.locator('.ad-qr svg').evaluate(async (svg) => {
    const image = new Image()
    image.src =
      'data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent(new XMLSerializer().serializeToString(svg))
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 180
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0, 180, 180)
    return Array.from(ctx.getImageData(0, 0, 180, 180).data)
  })
  const result = jsQR(Uint8ClampedArray.from(pixels), 180, 180)
  expect(Boolean(result)).toBe(true)
  const entry = new URL(result!.data)
  expect(entry.protocol).toBe('otpauth:')
  expect(entry.hostname).toBe('totp')
  expect(entry.searchParams.get('issuer')).toBe('PrintDrop')
  expect(entry.searchParams.get('secret') === secret).toBe(true)
  if (offset < 0) await expect.poll(() => Date.now() % 30000).toBeLessThan(27000)
  await page.getByLabel('Authenticator code', { exact: true }).fill(otp(secret, offset))
  await button(page, 'Verify authenticator').click()
  await expect(page.getByRole('heading', { name: 'Save your recovery key' })).toBeVisible()
  await expect(button(page, 'Continue')).toBeDisabled()
  await page.getByRole('checkbox').check()
  await button(page, 'Continue').click()
  return secret
}

// Run separately with npm test -- --first-admin. Only BrowserCheck's disposable MySQL is used.
if (process.env.PRINTDROP_TEST_DB_PORT) {
  test('first admin activation with the operator script and an authenticator', async ({ page }) => {
    await page.goto('/admin')
    await page.getByRole('link', { name: 'Continue with Chetqn Auth' }).click()
    const secret = await enroll(page, -1)
    const ids = page.locator('.ad-idbox code')
    await expect(ids.first()).toHaveText('./scripts/admin.sh --local')
    const id = await ids.last().innerText()
    await layout(page, 'first-admin')
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH }
    for (const name of ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_NAME', 'DB_PASSWORD', 'CHETQN_ISSUER'])
      env[name] = process.env['PRINTDROP_TEST_' + name]
    const issue = () =>
      spawnSync('../scripts/admin.sh', ['--external-db'], {
        env,
        input: id + '\n',
        encoding: 'utf8',
      })
    const issued = issue()
    expect(issued.status).toBe(0)
    const key = issued.stdout.trim().split('\n').at(-1)!
    expect(key.length).toBe(64)
    if (await button(page, 'Check access').isVisible()) await button(page, 'Check access').click()
    await expect(page.getByRole('heading', { name: 'Activate first admin' })).toBeVisible()
    await layout(page, 'activate')
    await page.getByLabel('One-time admin key').fill(key)
    await page.getByLabel('Authenticator code', { exact: true }).fill(otp(secret))
    await button(page, 'Activate admin access').click()
    await expect(page.getByRole('heading', { name: 'Daily requests' })).toBeVisible()
    await layout(page, 'empty')
    await section(page, 'Admins')
    await expect(page.locator('.ad-person')).toHaveCount(1)
    await expect(button(page, 'Remove admin')).toHaveCount(0)
    expect(issue().status).toBe(1)
    // Only this separate run can pause all intake without interfering with shop tests.
    await section(page, 'Settings')
    await page.getByLabel('Files per print order').selectOption('1')
    await page.getByLabel('Size per file').selectOption('6')
    await page.getByRole('switch', { name: 'Maintenance mode' }).check()
    await button(page, 'Review changes').click()
    await page.getByLabel('Reason for the activity log').fill('Prepare launch')
    await page.getByLabel('Authenticator code', { exact: true }).fill(otp(secret, 1))
    await button(page, 'Save settings').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await section(page, 'Storage')
    await page.getByRole('link', { name: /Maintenance is blocking uploads/ }).click()
    await expect(page.getByLabel('Size per file')).toHaveValue('6')
    await expect(page.getByLabel('Files per print order')).toHaveValue('1')
    await page.getByRole('link', { name: 'Back to PrintDrop' }).click()
    await expect(
      page.getByRole('heading', { name: 'New shop registrations are paused' }),
    ).toBeVisible()
    await page.getByRole('link', { name: 'Admin panel' }).click()
    await expect(page.getByRole('heading', { name: 'Daily requests' })).toBeVisible()
  })
}

test('admin setup, controls, grant, revocation and lock work with real PrintDrop sessions', async ({
  page,
  customer,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(100000)
  const slug = new URL(customer.url()).pathname.split('/')[2]
  await attach(customer, 'Poster.png')
  await submit(customer)
  await page.getByRole('button', { name: /^Shop menu/ }).click()
  await page.getByRole('link', { name: 'Admin panel' }).click()
  const secret = await enroll(page)
  const newAdmin = await page.locator('.ad-idbox code').innerText()
  await expect(page.locator('.ad-rail')).toHaveCount(0)

  const admin = await browser.newPage({ baseURL, viewport: page.viewportSize() })
  try {
    const session = process.env['PRINTDROP_TEST_SESSION_' + info.project.name]!
    const adminSecret = process.env['PRINTDROP_TEST_TOTP_' + info.project.name]!
    await admin.goto('/admin')
    await expect(admin.getByRole('heading', { name: 'Admin sign in' })).toBeVisible()
    await layout(admin, 'signin')
    const split = session.indexOf('=')
    await admin.context().addCookies([
      {
        url: baseURL!,
        name: session.slice(0, split),
        value: session.slice(split + 1),
        httpOnly: true,
        sameSite: 'Lax',
      },
    ])
    await admin.reload()
    const code = admin.getByLabel('Authenticator code', { exact: true })
    await expect(code).toBeVisible()
    await layout(admin, 'locked')
    // Exercise three successive steps of the server's clock-skew window without delaying the suite.
    await expect.poll(() => Date.now() % 30000).toBeLessThan(27000)
    await code.fill(otp(adminSecret, -1))
    await button(admin, 'Unlock panel').click()
    await expect(admin.getByRole('heading', { name: 'Daily requests' })).toBeVisible()
    await layout(admin, 'overview')
    await section(admin, 'Shops')
    await admin.getByRole('searchbox').fill(slug)
    const shop = admin.locator('a.ad-shop').filter({ hasText: slug })
    await expect(shop).toBeVisible()
    await expect(admin.locator('a.ad-shop')).toHaveCount(1)
    await layout(admin, 'shops')
    await shop.click()
    await admin.getByLabel('Storage limit (MB)').fill('200')
    await admin.getByRole('switch', { name: 'Pause uploads' }).check()
    await button(admin, 'Review changes').click()
    await admin.getByLabel('Reason for the activity log').fill('Temporary pause')
    await button(admin, 'Save changes').click()
    await expect(admin.getByText('Uploads paused', { exact: true })).toBeVisible()
    await layout(admin, 'detail')
    const response = await customer.request.get('/api/public/shops/' + slug)
    expect((await response.json()).uploadsPaused).toBeTruthy()
    await expect(admin.getByRole('link', { name: '/shop/' + slug })).toHaveAttribute(
      'href',
      '/shop/' + slug,
    )
    await admin.getByRole('link', { name: 'Shop report' }).click()
    await expect(admin.locator('.ad-totals strong').first()).toHaveText('1')
    await admin.getByRole('link', { name: 'Shop details' }).click()
    await admin.getByRole('link', { name: 'Shop history' }).click()
    await expect(admin.locator('.ad-event')).toHaveCount(1)
    await expect(admin.locator('.ad-event')).toContainText('Temporary pause')
    await admin.getByRole('link', { name: 'View all activity' }).click()
    await expect(admin.getByRole('link', { name: 'Shop details' })).toHaveCount(0)
    await admin.goBack()
    await admin.getByRole('link', { name: 'Shop details' }).click()
    await admin.getByRole('link', { name: /View members/ }).click()
    await expect(admin.getByText(newAdmin, { exact: true })).toBeVisible()
    await layout(admin, 'members')
    const dashboard = await page.context().newPage()
    try {
      await dashboard.goto('/dashboard')
      await expect(dashboard.getByRole('button', { name: /^Shop menu/ })).toBeVisible()
      await button(admin, 'Pause access').click()
      await admin.getByLabel('Reason for the activity log').fill('Review member')
      await admin.getByRole('dialog').getByRole('button', { name: 'Pause access' }).click()
      await expect(button(admin, 'Restore access')).toBeVisible()
      await expect(dashboard.getByRole('heading', { name: 'Shop access paused' })).toBeVisible({
        timeout: 20000,
      })
      await button(admin, 'Restore access').click()
      await admin.getByLabel('Reason for the activity log').fill('Review finished')
      await admin.getByRole('dialog').getByRole('button', { name: 'Restore access' }).click()
      await expect(button(admin, 'Pause access')).toBeVisible()
      await button(dashboard, 'Try again').click()
      await expect(dashboard.getByRole('button', { name: /^Shop menu/ })).toBeVisible()
    } finally {
      await dashboard.close()
    }
    await section(admin, 'Orders & payments')
    await admin.getByLabel('Report period').selectOption('30')
    await expect(admin.locator('.ad-plot button')).toHaveCount(30)
    await layout(admin, 'activity')
    await section(admin, 'Storage')
    await expect(button(admin, 'Pause all uploads')).toBeVisible()
    await layout(admin, 'storage')
    await button(admin, 'Pause all uploads').click()
    await expect(
      admin.getByRole('dialog').getByLabel('Authenticator code', { exact: true }),
    ).toBeVisible()
    await button(admin, 'Cancel').click()
    await section(admin, 'Form sources')
    await expect(admin.locator('.ad-source')).toHaveCount(11)
    await layout(admin, 'sources')
    await section(admin, 'Settings')
    await admin.getByLabel('Files per print order').selectOption('2')
    await admin.getByLabel('Size per file').selectOption('8')
    await admin.getByRole('switch', { name: 'Maintenance mode' }).check()
    await button(admin, 'Review changes').click()
    await expect(admin.getByRole('dialog')).toContainText('2 files per print order, 8 MB per file')
    await expect(button(admin, 'Save settings')).toBeDisabled()
    await layout(admin, 'settings')
    await button(admin, 'Cancel').click()
    await section(admin, 'Admins')
    await button(admin, 'Add admin').click()
    await admin.getByLabel('Account ID', { exact: true }).fill(newAdmin)
    await button(admin, 'Check account').click()
    await expect(admin.getByRole('heading', { name: 'Grant full admin access?' })).toBeVisible()
    await layout(admin, 'grant')
    await code.fill(otp(adminSecret))
    await button(admin, 'Grant access').click()
    const person = admin.locator('.ad-person').filter({ hasText: newAdmin })
    await expect(person).toBeVisible()
    await layout(admin, 'admins')
    if (await button(page, 'Check access').isVisible()) await button(page, 'Check access').click()
    await page.getByLabel('Authenticator code', { exact: true }).fill(otp(secret, 1))
    await button(page, 'Unlock panel').click()
    await expect(page.getByRole('heading', { name: 'Daily requests' })).toBeVisible()
    await person.getByRole('button', { name: 'Remove admin' }).click()
    await code.fill(otp(adminSecret, 1))
    await admin.getByRole('dialog').getByRole('button', { name: 'Remove admin' }).click()
    await expect(person).toHaveCount(0)
    await page.reload()
    await expect(button(page, 'Check access')).toBeVisible()
    await section(admin, 'Activity log')
    await expect(admin.getByText('Admin revoked', { exact: true }).first()).toBeVisible()
    await layout(admin, 'events')
    await button(admin, 'Lock').click()
    await expect(button(admin, 'Unlock panel')).toBeVisible()
    expect((await admin.request.get('/api/admin/overview')).status()).toBe(403)
  } finally {
    await admin.close()
  }
})

test('admin sign-in goes to the panel without a shop', async ({ page }) => {
  await page.goto('/admin')
  await page.getByRole('link', { name: 'Continue with Chetqn Auth' }).click()
  await expect(button(page, 'Set up authenticator')).toBeVisible()
  await expect(page).toHaveURL('/admin')
  await button(page, 'Sign out').click()
  await expect(page.getByRole('heading', { name: 'Admin sign in' })).toBeVisible()
})
