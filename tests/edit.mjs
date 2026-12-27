import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await page.goto(process.argv[2] + '/README.md?sync')
  await page.click('#edit')
  await page.fill('#editor textarea', '# From browser')
  await page.click('#save')
  await page.waitForSelector('main article h1:text("From browser")')
  console.log('Browser saved')
  await page.waitForSelector('main article h1:text("From terminal")')
  await page.click('#edit')
  await page.fill('#editor textarea', '# Draft')
  console.log('Draft open')
  await page.waitForSelector('#editor small:text("Paired reader moved")')
  assert.equal(await page.inputValue('#editor textarea'), '# Draft')
  page.once('dialog', (d) => d.accept())
  await page.click('#cancel-edit')
  await page.waitForSelector('main article h1:text("Other note")')
  console.log('Followed after discard')
} finally {
  await browser.close()
}
