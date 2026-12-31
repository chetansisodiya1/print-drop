import { expect, type Page } from '@playwright/test'
import { attach, openOrder, shopNav, signedDocument, submit, test } from './shop'

test('shop sign-in keeps the storefront and actions in view on phones and laptops', async ({
  page,
}) => {
  await page.goto('/sign-in')
  await expect(page).toHaveTitle('Shopkeeper sign in · PrintDrop')
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'PrintDrop home' })).toHaveAttribute('href', '/')
  const artwork = page.locator('.shop-scene img')
  await expect(artwork).toBeVisible()
  await artwork.evaluate((image: HTMLImageElement) => image.decode())
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [
    [300, 560],
    [390, 844],
    [568, 320],
    [640, 360],
    [768, 1024],
    [850, 640],
    [1024, 576],
    [1470, 768],
  ]) {
    await page.setViewportSize({ width, height })
    const fits = await page.evaluate(() => {
      const root = document.documentElement
      const login = document.querySelector('main')!
      const bounds = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      // Chromium can round the intersection ratio of a fully visible, transformed image below 1.
      const inView = (box: DOMRect) =>
        box.left >= 0 &&
        box.top >= 0 &&
        box.right <= root.clientWidth &&
        box.bottom <= root.clientHeight
      const copy = bounds('.login-copy')
      const shop = bounds('.shop-scene img')
      return (
        root.scrollWidth <= root.clientWidth &&
        root.scrollHeight <= root.clientHeight &&
        login.scrollHeight <= login.clientHeight &&
        login.scrollWidth <= login.clientWidth &&
        [shop, copy, bounds('.login-head'), bounds('.login-qr'), bounds('.login-auth')].every(
          inView,
        ) &&
        bounds('.login-head').bottom < copy.top &&
        copy.bottom < bounds('.login-qr').top &&
        (copy.bottom < shop.top || copy.right < shop.left)
      )
    })
    expect(fits, `Sign-in fits at ${width} × ${height}`).toBe(true)
    await expect(artwork).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Continue with Chetqn Auth' })).toBeInViewport()
  }
})

test('sign-in help and QR instructions return focus to the original button', async ({ page }) => {
  await page.goto('/sign-in')
  const help = page.getByRole('button', { name: 'Help', exact: true })
  const customer = page.getByRole('complementary').getByRole('button', { name: /Here to print/ })
  const dialog = page.getByRole('dialog', { name: 'Sign-in help' })
  const qr = page.getByRole('dialog', { name: 'Using a shop QR' })
  await help.press('Enter')
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveText(['Shop owners', 'Staff'])
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(help).toBeFocused()

  await help.click()
  await dialog.getByRole('button', { name: 'Here to print or fill a form?' }).click()
  await expect(qr.getByRole('listitem')).toHaveCount(3)
  await expect(qr).toContainText('Print documents or Online forms')
  await qr.getByRole('button', { name: 'Got it' }).click()
  await expect(qr).toBeHidden()
  await expect(help).toBeFocused()

  await customer.click()
  await qr.getByRole('button', { name: 'Close' }).click()
  await expect(qr).toBeHidden()
  await expect(customer).toBeFocused()
})

test('the auth button keeps its colour and size on hover and opens login once', async ({
  page,
}) => {
  let requests = 0
  await page.route('**/auth/login', (route) => {
    requests++
    return route.fulfill({ contentType: 'text/html', body: '<title>Sign in</title>' })
  })
  await page.goto('/sign-in')
  const auth = page.getByRole('button', { name: 'Continue with Chetqn Auth' })
  await expect(auth).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  const appearance = () =>
    auth.evaluate((button) => {
      const style = getComputedStyle(button)
      return {
        colour: style.backgroundColor,
        image: style.backgroundImage,
        bounds: button.getBoundingClientRect().toJSON(),
      }
    })
  const initial = await appearance()
  expect(initial.image).toBe('none')
  await auth.hover()
  if (await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) {
    await expect(auth.locator('.auth-arrow')).not.toHaveCSS('transform', 'none')
  }
  expect(await appearance()).toEqual(initial)
  await auth.dblclick()
  const opening = page.getByRole('button', { name: 'Opening Chetqn Auth…' })
  await expect(opening).toBeDisabled()
  await expect(opening).toHaveAttribute('aria-busy', 'true')
  // Finishing the initial page load after an early click must not cancel the redirect.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow')))
  await expect(page.locator('.flight .jet')).not.toHaveCSS('animation-name', 'none')
  await expect(page).toHaveURL('/auth/login')
  expect(requests).toBe(1)
  await page.goBack()
  await expect(auth).toBeEnabled()
})

test('reduced motion skips the plane animation and still opens shop sign-in', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/sign-in')
  await page.getByRole('button', { name: 'Continue with Chetqn Auth' }).press('Enter')
  await expect(page).toHaveURL('/setup')
})

test('localhost bookmarks land on the registered sign-in host with their path and query', async ({
  page,
  baseURL,
}) => {
  const bookmark = new URL('/sign-in?error=1', baseURL)
  bookmark.hostname = 'localhost'
  await page.goto(bookmark.href)
  await expect(page).toHaveURL('/sign-in?error=1')
  await expect(page.getByRole('alert')).toContainText('Sign-in didn’t finish')
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [1024, 576],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('button', { name: 'Continue with Chetqn Auth' })).toBeInViewport({
      ratio: 1,
    })
    await expect(page.getByRole('complementary')).toBeInViewport({ ratio: 1 })
  }
})

test('a failed session request offers retry, then requires shop sign-in', async ({ page }) => {
  await page.route('**/api/session', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await page.goto('/dashboard')
  await expect(page.getByRole('heading', { name: 'Couldn’t open your workspace' })).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page).toHaveURL('/sign-in')
  await expect(page.getByRole('button', { name: 'Continue with Chetqn Auth' })).toBeVisible()
  await expect(page.getByRole('searchbox')).toHaveCount(0)
})

test('the displayed shortcut finds an order in the queue and in history', async ({
  page,
  customer,
  browserName,
}) => {
  await attach(customer, 'Poster.png')
  const code = await submit(customer)
  // Exercise both key labels regardless of the OS used by the test runner.
  const mac = browserName === 'chromium'
  await page.addInitScript(
    (platform) => {
      Object.defineProperty(navigator, 'platform', { value: platform })
    },
    mac ? 'MacIntel' : 'Win32',
  )
  const input = page.getByRole('searchbox', { name: 'Search by order code' })
  await page.getByRole('button', { name: 'Refresh orders' }).click()
  await expect(page.locator('.jobcode')).toHaveText(code)
  await input.fill('poster.png')
  await expect(input).toHaveValue('poster.png')
  await expect(page.locator('.jobcode')).toHaveText(code)
  expect(page.url()).not.toContain('poster')
  await page.reload()
  await expect(input).toHaveValue('')
  const shortcut = mac ? 'Meta+k' : 'Control+k'
  const hint = page.locator('.search kbd')
  await expect(page.locator('.jobcode')).toHaveText(code)
  const cards = page.locator('.queue-tabs button')
  await expect(cards).toHaveCount(4)
  await expect(cards.locator('b')).toHaveText(['1', '1', '0', '0'])
  const viewport = page.viewportSize()!
  for (const width of [300, 360, 561, 768, 1280]) {
    await page.setViewportSize({ width, height: 600 })
    const fits = await cards.evaluateAll((items) =>
      items.every((card) => {
        const rect = card.getBoundingClientRect()
        return (
          rect.top === items[0].getBoundingClientRect().top &&
          rect.left >= 0 &&
          rect.right <= window.innerWidth &&
          card.scrollWidth <= card.clientWidth &&
          card.scrollHeight <= card.clientHeight
        )
      }),
    )
    expect(fits, 'All four status filters fit in one row at ' + width + 'px').toBe(true)
    await expect(hint).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('button', { name: 'Refresh orders' })).toBeInViewport({ ratio: 1 })
    const inputWidth = await input.evaluate((field) => field.clientWidth)
    expect(inputWidth, 'Room for the order code at ' + width + 'px').toBeGreaterThanOrEqual(120)
  }
  await page.setViewportSize({ width: viewport.width, height: 320 })
  await page.getByRole('button', { name: /^New \d+/ }).click()
  await expect(hint).toBeVisible()
  await expect(hint).toHaveText(mac ? '⌘ K' : 'Ctrl K')
  await expect(input).toHaveAttribute('aria-keyshortcuts', mac ? 'Meta+K' : 'Control+K')
  await page.keyboard.press('k')
  await expect(input).not.toBeFocused()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.keyboard.press(shortcut)
  await expect(input).toBeFocused()
  const top = await input.evaluate((field) => field.getBoundingClientRect().top)
  const header = await page
    .locator('.desk-head')
    .evaluate((el) => el.getBoundingClientRect().bottom)
  expect(top).toBeGreaterThanOrEqual(header)
  await page.setViewportSize(viewport)
  await page.keyboard.type('missing')
  await expect(page.getByRole('heading', { name: 'No matching orders' })).toBeVisible()
  await page.keyboard.press(shortcut)
  const query = code.replace('-', '').toLowerCase()
  await page.keyboard.type(query)
  await expect(input).toHaveValue(query)
  await expect(page.locator('.jobcode')).toHaveText(code)
  await expect(page).toHaveURL(
    (url) => url.searchParams.get('filter') === 'new' && url.searchParams.get('q') === query,
  )
  await expect(page.getByRole('button', { name: /^New \d+/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await page.getByRole('button', { name: 'Shop menu' }).click()
  const dialog = page.getByRole('dialog')
  await page.keyboard.press(shortcut)
  await expect(dialog).toBeVisible()
  await expect(input).not.toBeFocused()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await customer.getByRole('button', { name: 'Cancel order' }).click()
  await customer.getByRole('dialog').getByRole('button', { name: 'Cancel order' }).click()
  await expect(customer.getByRole('heading', { name: 'Order cancelled' })).toBeVisible()
  await expect(customer.getByText(/30 minutes after the order closes/)).toBeVisible()
  await shopNav(page, 'History')
  await expect(page.getByRole('heading', { name: 'Order history' })).toBeVisible()
  await expect(hint).toBeVisible()
  await page.keyboard.press(shortcut)
  await expect(input).toBeFocused()
  await page.keyboard.type(code)
  await expect(input).toHaveValue(code)
  await expect(page.locator('.jobcode')).toHaveText(code)
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Shop menu' }).click()
  await dialog.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/sign-in')
  await page.goto('/dashboard/history')
  await expect(page).toHaveURL('/sign-in')
})

async function expectProgress(page: Page, current: string) {
  const collapsed = page.locator('details.order-progress:not([open]) > summary')
  if (page.url().includes('/dashboard')) {
    await expect(page).toHaveURL(/\/dashboard\/orders\//)
    await expect(page.locator('details.order-progress')).toBeVisible()
    if (await collapsed.isVisible()) await collapsed.click()
  }
  const timeline = page.getByRole('list', { name: 'Order progress' })
  await expect(timeline.locator('li > div')).toHaveText([
    'Submitted',
    'Accepted',
    'Printing',
    'Ready for pickup',
    'Collected',
  ])
  await expect(timeline.locator('[aria-current="step"] > div')).toHaveText(current)
}

test('three queue filters follow the five steps shown to shop and customer', async ({
  page,
  customer,
}) => {
  await attach(customer, 'Poster.png')
  await expect(customer.getByText(/1 hour after collection or at order expiry/)).toBeVisible()
  const code = await submit(customer)
  await expectProgress(customer, 'Submitted')
  await expect(customer.getByText(/Order expires on .* unless the status changes/)).toBeVisible()
  const cards = page.locator('.panels button')
  const counts = cards.locator('b')
  const queue = page.getByRole('link', { name: 'Order queue', exact: true })
  const pickup = page.getByText(/Pickup closes on/)
  const print = page.getByRole('button', { name: 'Print Poster.png' })
  const collect = page.getByRole('button', { name: 'Mark collected', exact: true })
  const refresh = customer.getByRole('button', { name: 'Refresh order status' })
  await page.getByRole('button', { name: 'Refresh orders' }).click()
  await expect(cards).toHaveCount(3)
  for (const [n, label] of ['New', 'In progress', 'Ready'].entries())
    await expect(cards.nth(n)).toHaveAccessibleName(new RegExp(label))
  await expect(counts).toHaveText(['1', '0', '0'])
  await page.getByRole('button', { name: /^New \d+/ }).click()
  await page.getByRole('link', { name: 'Review & print · ' + code }).click()
  await expectProgress(page, 'Submitted')
  await expect(collect).toHaveCount(0)
  await page.getByRole('button', { name: 'Accept order' }).click()
  await expectProgress(page, 'Accepted')
  await expect(page.getByText(/Order expires on .* unless the status changes/)).toBeVisible()
  await expect(collect).toHaveCount(0)
  await expect(pickup).toHaveCount(0)
  await refresh.click()
  await expectProgress(customer, 'Accepted')
  await expect(customer.getByRole('button', { name: 'Cancel order' })).toHaveCount(0)

  await queue.click()
  await expect(counts).toHaveText(['0', '1', '0'])
  await expect(page.locator('.jobcode')).toHaveCount(0)
  await page.getByRole('button', { name: /In progress/ }).click()
  await page.getByRole('link', { name: 'Print files · ' + code }).click()
  await expect(print).toBeEnabled()
  await page.evaluate(() => {
    const frames = HTMLIFrameElement.prototype
    const get = Object.getOwnPropertyDescriptor(frames, 'contentWindow')!.get!
    Object.defineProperty(frames, 'contentWindow', {
      configurable: true,
      get() {
        const child = get.call(this)
        if (child) child.print = () => child.dispatchEvent(new Event('afterprint'))
        return child
      },
    })
  })
  await print.click()
  await expectProgress(page, 'Printing')
  await expect(collect).toHaveCount(0)
  await expect(pickup).toHaveCount(0)
  await refresh.click()
  await expectProgress(customer, 'Printing')
  await expect(customer.getByRole('heading', { name: 'Printing now' })).toBeVisible()

  await queue.click()
  await expect(counts).toHaveText(['0', '1', '0'])
  await expect(page.getByRole('button', { name: /In progress/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('link', { name: 'Print files · ' + code }).click()
  await expect(print).toBeEnabled()
  await page.getByRole('button', { name: 'Mark ready' }).click()
  await expectProgress(page, 'Ready for pickup')
  await expect(print).toHaveCount(0)
  await expect(pickup).toBeVisible()
  await refresh.click()
  await expectProgress(customer, 'Ready for pickup')
  await expect(customer.getByRole('heading', { name: 'Ready for pickup' })).toBeVisible()
  await expect(customer.getByText(/Show this code and pay .* within 2 hours/)).toBeVisible()
  await expect(customer.getByText(/Pickup closes on/)).toHaveText(await pickup.innerText())

  await queue.click()
  await expect(counts).toHaveText(['0', '0', '1'])
  await expect(page.locator('.jobcode')).toHaveCount(0)
  await page.getByRole('button', { name: /^Ready \d+/ }).click()
  await page.getByRole('link', { name: 'Open · ' + code }).click()
  await collect.click()
  const confirm = page.getByRole('dialog')
  await expect(confirm).toContainText(code)
  await expect(confirm).toContainText('1 hour')
  await confirm.getByRole('button', { name: 'Go back' }).click()
  await expectProgress(page, 'Ready for pickup')
  await expect(print).toHaveCount(0)
  await collect.click()
  await confirm.getByRole('button', { name: 'Mark collected' }).click()
  await expectProgress(page, 'Collected')
  await expect(print).toHaveCount(0)
  await expect(page.getByText(/1 hour after collection/)).toBeVisible()
  await expect(collect).toHaveCount(0)
  await customer.reload()
  await expectProgress(customer, 'Collected')
  await expect(customer.getByText(/1 hour after collection/)).toBeVisible()
  await page.getByRole('link', { name: 'Back to active orders' }).click()
  await expect(counts).toHaveText(['0', '0', '0'])
  await shopNav(page, 'History')
  await expect(page.locator('.jobcode')).toHaveText(code)
  await expect(page.locator('.status')).toHaveText('Collected')
})

test('a rejected order shows the reason and the deletion notice on both screens', async ({
  page,
  customer,
}) => {
  await attach(customer, 'Poster.png')
  await openOrder(page, await submit(customer))
  await page.getByRole('button', { name: 'Reject order' }).click()
  const dialog = page.getByRole('dialog')
  const reason = 'Please send a higher resolution image.'
  await dialog.getByLabel('Reason for rejection').fill(reason)
  await dialog.getByRole('button', { name: 'Reject order' }).click()
  await expect(page.locator('.status')).toHaveText('Rejected')
  await customer.reload()
  await expect(customer.getByRole('heading', { name: 'Order declined' })).toBeVisible()
  for (const screen of [page, customer]) {
    await expect(screen.getByText(reason, { exact: true })).toBeVisible()
    await expect(screen.getByText(/30 minutes after the order closes/)).toBeVisible()
    await expect(screen.locator('.timeline li > div')).toHaveText(['Submitted', 'Rejected'])
  }
})

test('an interrupted second file resumes without duplicating the upload or the order', async ({
  page,
  customer,
}) => {
  await attach(customer, 'Resume.pdf', 'Poster.png')
  const uploads: string[] = []
  await customer.route(signedDocument, async (route) => {
    const request = route.request()
    if (request.method() === 'PUT') {
      uploads.push(new URL(request.url()).pathname)
      if (uploads.length === 2) return route.abort('failed')
    }
    await route.continue()
  })
  await customer.getByRole('button', { name: 'Review order' }).click()
  await customer.getByRole('button', { name: 'Send print request' }).click()
  await expect(customer.getByRole('alert')).toContainText('Upload interrupted')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'No orders here yet' })).toBeVisible()
  await customer.getByRole('button', { name: 'Retry upload' }).click()
  await expect(customer.locator('.ticket-code')).toBeVisible()
  expect(uploads).toHaveLength(3)
  expect(uploads[1]).not.toBe(uploads[0])
  expect(uploads[2]).toBe(uploads[1])
  await openOrder(page, await customer.locator('.ticket-code').innerText())
  await expect(page.getByRole('button', { name: 'Print Resume.pdf' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Print Poster.png' })).toBeVisible()
})
