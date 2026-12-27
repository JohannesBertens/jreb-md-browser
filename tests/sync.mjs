// tests/terminal.py drives the other end of the same session.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch()
try {
  const origin = process.argv[2]
  const home = origin + '/README.md'
  const guide = origin + '/notes/Guide.md#setup-1'
  const api = origin + '/~/v2/navigation?file=notes%2FGuide.md'
  const post = (url, source) =>
    fetch(url, { method: 'POST', headers: { Origin: source } })
  assert.equal((await post(api, 'https://other.invalid')).status, 403)
  assert.equal((await post(api + 'x', origin)).status, 404)

  const context = await browser.newContext()
  context.setDefaultTimeout(5000)
  const posts = [],
    scrolls = []
  context.on('response', (r) => {
    if (r.request().method() !== 'POST') return
    const params = new URL(r.url()).searchParams
    if (!params.has('offset')) posts.push(r.status())
    // Resizing the previous document can scroll it before navigation.
    else if (params.get('file') === 'Scroll.md') scrolls.push(r.status())
  })
  const page = await context.newPage()
  const mirror = await context.newPage()
  await page.goto(home + '?sync#field-guide')
  await mirror.goto(home + '?sync#field-guide')
  await page.getByText('the second setup').click()
  await page.waitForURL(guide)
  // The terminal goes back. Its navigation should not be echoed as a POST.
  await page.waitForURL(home)
  await mirror.waitForURL(home)
  assert.deepEqual(posts, [204])
  await page.goBack()
  await page.waitForURL(guide)
  await page.waitForURL(home)
  await mirror.waitForURL(home)
  assert.deepEqual(posts, [204, 204])
  console.log('Ready for terminal link')
  await Promise.all([page.waitForURL(guide), mirror.waitForURL(guide)])
  assert.deepEqual(posts, [204, 204])
  // Rapid heading changes must settle on the most recent destination.
  await page.evaluate(() => {
    location.hash = 'guide'
    location.hash = 'setup'
  })
  await mirror.waitForURL(origin + '/notes/Guide.md#setup')
  console.log('Heading synchronized')
  await page.getByRole('searchbox').fill('readme')
  await page.locator('#results a').first().click()
  await mirror.waitForURL(home)
  console.log('Navigation synchronized')
  await new Promise((resolve) => process.stdin.resume().once('data', resolve))
  process.stdin.pause()
  await mirror.setViewportSize({ width: 390, height: 640 })
  await page.setViewportSize({ width: 1600, height: 900 })
  await context.route('https://slow.invalid/image.png', () => {})
  await page.goto(origin + '/Scroll.md', { waitUntil: 'domcontentloaded' })
  await mirror.waitForURL(origin + '/Scroll.md', {
    waitUntil: 'domcontentloaded',
  })
  for (const tab of [page, mirror]) {
    await tab.getByText('Passage 050').waitFor()
    await tab.evaluate(() => document.fonts.ready)
  }
  assert.ok(
    await page.locator('article').evaluate((el) => el.clientWidth > 850),
  )
  await page
    .getByText('Passage 050')
    .evaluate((el) =>
      window.scrollTo(
        0,
        el.getBoundingClientRect().top +
          scrollY -
          document.querySelector('main header').offsetHeight -
          16,
      ),
    )
  await mirror.waitForFunction(
    () =>
      Math.abs(
        document.querySelectorAll('article p')[50]?.getBoundingClientRect()
          .top -
          document.querySelector('main header').offsetHeight -
          16,
      ) < 5,
  )
  const before = await page.evaluate(() => scrollY)
  await page.keyboard.down('F2')
  await page.locator('.markdown-source').waitFor()
  assert.equal(await mirror.locator('article p').first().isVisible(), true)
  await page.keyboard.up('F2')
  assert.equal(await page.evaluate(() => scrollY), before)
  console.log('Browser scrolled')
  for (const tab of [page, mirror]) {
    await tab.waitForFunction(
      () =>
        Math.abs(
          document.querySelectorAll('article p')[55]?.getBoundingClientRect()
            .top -
            document.querySelector('main header').offsetHeight -
            16,
        ) < 5,
    )
  }
  console.log('Terminal scrolled')
  for (const tab of [page, mirror])
    await tab.waitForFunction(
      () => scrollY + innerHeight >= document.documentElement.scrollHeight - 1,
    )
  console.log('At bottom')
  for (const tab of [page, mirror])
    await tab.waitForFunction(() => scrollY === 0)
  assert.deepEqual(scrolls, [204])
  console.log('Search ready')
  for (const tab of [page, mirror])
    await tab.waitForFunction(
      () =>
        Math.abs(
          document.querySelectorAll('article p')[70]?.getBoundingClientRect()
            .top -
            document.querySelector('main header').offsetHeight -
            16,
        ) < 5,
    )
  console.log('Search synchronized')
  for (const tab of [page, mirror])
    await tab.waitForFunction(() => scrollY === 0)
  assert.deepEqual(scrolls, [204])
  await page.locator('label').filter({ hasText: 'Contents' }).click()
  await page.getByRole('searchbox').fill('Passage 035')
  await page.locator('#results a').first().click({ noWaitAfter: true })
  await page.locator('article mark').first().waitFor()
  await mirror.waitForFunction(() => {
    const y = document
      .querySelectorAll('article p')[35]
      .getBoundingClientRect().top
    return y >= -10 && y < innerHeight
  })
  console.log('Browser search synchronized')
  await new Promise((resolve) => process.stdin.resume().once('data', resolve))
  process.stdin.pause()
  await page.getByRole('button', { name: 'Link graph' }).click()
  await page.getByLabel('Graph scope').selectOption('folder')
  await page
    .locator('#graph-list')
    .getByText('README.md', { exact: true })
    .click()
  await mirror.waitForURL(home)
  console.log('Graph synchronized')
  await Promise.all([
    page.waitForURL(origin + '/Graph.md'),
    mirror.waitForURL(origin + '/Graph.md'),
  ])
  console.log('Scroll synchronized')
} finally {
  await browser.close()
}
