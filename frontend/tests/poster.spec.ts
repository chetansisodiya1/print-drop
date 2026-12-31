import { readFile } from 'node:fs/promises'
import { expect } from '@playwright/test'
import jsQR from 'jsqr'
import { capturePrints, readPrint } from './printCapture'
import { test } from './shop'

test('one shop QR opens the public service chooser and prints without private data', async ({
  page,
  customer,
}) => {
  const path = new URL(customer.url()).pathname.replace(/\/order$/, '')
  const open = page.getByRole('button', { name: 'Shop QR code' })
  const dialog = page.getByRole('dialog', { name: 'Shop QR code' })
  await open.click()
  await expect(dialog.getByText('This computer only')).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'Open local shop' })).toHaveAttribute('href', path)
  await expect(dialog.locator('canvas')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Print poster' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Close' }).click()
  const origin = 'https://print.example.org'
  await page.route('**/api/session', async (route) => {
    const response = await route.fetch()
    const session = await response.json()
    session.member.shopOrigin = origin
    await route.fulfill({ response, json: session })
  })
  await page.reload()
  const prints = await capturePrints(page)
  await open.click()
  const url = origin + path
  await expect(dialog.getByRole('link', { name: 'View shop page' })).toHaveAttribute('href', url)
  await expect(dialog.getByText('12 Station Road, Delhi')).toBeVisible()
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          document.body.dataset.copied = text
        },
      },
    }),
  )
  await dialog.getByRole('button', { name: 'Copy shop link' }).click()
  await expect(dialog.getByText('Shop link copied')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-copied', url)
  const data = await dialog.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 320
    const context = canvas.getContext('2d')!
    context.drawImage(c, 0, 0, 320, 320)
    return {
      pixels: Array.from(context.getImageData(0, 0, 320, 320).data),
      png: c.toDataURL('image/png'),
    }
  })
  expect(jsQR(Uint8ClampedArray.from(data.pixels), 320, 320)?.data).toBe(url)
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download QR' }).click()
  const image = await readFile(await (await download).path())
  expect(image.toString('base64')).toBe(data.png.split(',')[1])
  await dialog.getByRole('button', { name: 'Print poster' }).click()
  await expect.poll(() => prints.length).toBe(1)
  const printed = await readPrint(page)
  if (!('html' in printed)) throw Error('Expected a printable counter poster')
  expect(printed.html).toContain(data.png)
  expect(printed.html).toContain(url)
  expect(printed.html).not.toMatch(/\/dashboard|\/track\/|\/application\/|upi:\/\//)
})
