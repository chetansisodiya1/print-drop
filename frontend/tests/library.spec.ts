import { expect } from '@playwright/test'
import { test } from './shop'
import { catalogue } from '../src/tools/catalogue'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { zipSync, unzipSync, strToU8 } from 'fflate'

const sample = (name: string) => resolve('../backend/src/test/resources/documents', name)
const count: Record<string, number> = {
  merge: 10,
  mix: 10,
  reverse: 5,
  remove: 4,
  extract: 1,
  organize: 1,
  blank: 10,
  odd: 3,
  booklet: 4,
  nup: 3,
  passport: 1,
  imagesPdf: 2,
  office: 1,
  officePdf: 2,
  fillPdf: 1,
}
for (const group of ['PDF', 'Photos', 'Print', 'Files', 'Counter']) {
  test('Document Tools · ' + group, async ({ page, customer }) => {
    test.setTimeout(180000)
    await customer.close()
    await page.goto('/dashboard/tools')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const search = page.getByLabel('Search tools')
    if (group === 'PDF') {
      const categories = page.getByRole('group', { name: 'Tool categories' })
      const fits = await categories
        .getByRole('button')
        .evaluateAll((buttons) =>
          buttons.every((button) => button.scrollWidth <= button.clientWidth + 1),
        )
      expect(fits, 'Category labels must not overlap when the list scrolls').toBe(true)
      await search.fill('merge pdf')
      await button('Favourite Merge PDF').click()
      await button('Favourites').click()
      await expect(button('Merge PDF')).toBeVisible()
    }
    await button(group).click()
    let qr: Buffer | undefined
    for (const [id, item] of Object.entries(catalogue).filter(([, v]) => v.group === group)) {
      await test.step(item.title, async () => {
        await button(item.title).click()
        const form = page.locator('.tool-work form')
        await expect(form).toBeVisible()
        const pick = form.locator('input[type=file]').first()
        if (id === 'readQr') {
          await pick.setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer: qr! })
        } else if (id === 'fillPdf') {
          const doc = await PDFDocument.create()
          doc.getForm().createTextField('Applicant').addToPage(doc.addPage())
          await pick.setInputFiles({
            name: 'fields.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from(await doc.save()),
          })
          await form.getByLabel('Applicant').fill('Riya')
        } else if (id === 'officePdf') {
          await pick.setInputFiles(sample('Report.docx'))
        } else if (id === 'office') {
          await pick.setInputFiles({
            name: 'sample.docx',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            buffer: Buffer.from(
              zipSync({
                'word/document.xml': strToU8('<document><p><t>Report</t></p></document>'),
              }),
            ),
          })
        } else if (id === 'textPdf' || id === 'combineText') {
          const text = {
            name: 'data.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('Print sample'),
          }
          await pick.setInputFiles(item.multiple ? [text, text] : text)
        } else if (item.accept) {
          const file = sample(item.accept === 'application/pdf' ? 'Project.pdf' : 'Poster.png')
          await pick.setInputFiles(item.multiple ? [file, file] : file)
        }
        if (id === 'sign')
          await form.locator('[name=signature]').setInputFiles(sample('Poster.png'))
        for (const [name, value] of Object.entries({
          label: 'Copy',
          text: 'Print 123',
          amount: '100',
          from: '2000-01-01',
          to: '2026-01-01',
        })) {
          const input = form.locator('[name=' + name + ']')
          if (await input.count()) await input.fill(value)
        }
        if (['extract', 'organize', 'remove'].includes(id))
          await form.locator('[name=pages]').fill('1')
        await form
          .getByRole('button', {
            name: id === 'officePdf' ? 'Convert to PDF' : item.title,
            exact: true,
          })
          .click()
        await expect(form.locator('.dt-result,pre,[role=alert]').first(), item.title).toBeVisible({
          timeout: 15000,
        })
        await expect(form.locator('[role=alert]'), item.title).toHaveCount(0, { timeout: 500 })
        if (id === 'merge') {
          await form.getByRole('button', { name: 'Preview PDF' }).click()
          await expect(form.getByText('Page 1 of 10')).toBeVisible()
        }
        if (id === 'readQr') await expect(form.locator('pre')).toHaveText('Print 123')
        if (id === 'qr')
          qr = Buffer.from(
            await form
              .locator('a[download]')
              .evaluate(async (a) =>
                Array.from(
                  new Uint8Array(await (await fetch((a as HTMLAnchorElement).href)).arrayBuffer()),
                ),
              ),
          )
        if (id === 'gst') await expect(form.locator('pre')).toContainText('118.00')
        if (id === 'age') await expect(form.locator('pre')).toContainText('26 completed')
        if (id in count || id === 'split' || id === 'tiles') {
          const buf = await form
            .locator('a[download]')
            .evaluate(async (a) =>
              Array.from(
                new Uint8Array(await (await fetch((a as HTMLAnchorElement).href)).arrayBuffer()),
              ),
            )
          const data = Uint8Array.from(buf)
          if (id in count) {
            const doc = await PDFDocument.load(data)
            expect(doc.getPageCount()).toBe(count[id])
            if (id === 'fillPdf')
              expect(doc.getForm().getTextField('Applicant').getText()).toBe('Riya')
          } else expect(Object.keys(unzipSync(data))).toHaveLength(id === 'split' ? 5 : 4)
        }
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
          item.title,
        ).toBeLessThanOrEqual(1)
        await button('All tools').click()
      })
    }
    await button('Recent').click()
    await expect(page.locator('.tool-card').first()).toBeVisible()
  })
}
