import { test } from 'node:test'
import { mkdir, readFile, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { request } from 'node:http'
import assert from 'node:assert/strict'
import { start } from './launcher.js'
import { chromium } from 'playwright'

test('wire compatibility and shared navigation fixture', async (t) => {
  const expected = JSON.parse(await readFile('fixtures/expected.json', 'utf8'))
  const { server, url } = await start(resolve('fixtures'))
  t.after(() => server.close())
  const json = async (path) => (await fetch(url + path)).json()
  assert.deepEqual((await json('~/index')).files, expected.files)
  assert.equal(typeof (await json('~/page/notes/Guide.md')), 'string')
  assert.equal((await fetch(url + 'missing.md')).status, 200)
  assert.equal((await fetch(url + '~/page/missing.md')).status, 404)
  assert.equal((await fetch(url, { method: 'POST' })).status, 403)
  await new Promise((ok, fail) =>
    request(url, { headers: { Host: 'invalid.example' } }, (res) => {
      res.resume()
      if (res.statusCode === 403) ok()
      else fail(Error('Host header accepted'))
    })
      .on('error', fail)
      .end(),
  )
  const hits = await json('~/search?q=' + encodeURIComponent(expected.query))
  assert.equal(hits[0].file, expected.target)
  const refs = await json('~/search?backlinks=' + expected.target)
  assert.equal(refs.length, 1)
  assert.equal(refs[0].file, expected.initial)
  const index = await json('~/v2/index')
  assert.equal(index.sync, false)
  assert.equal((await fetch(url + '~/v2/navigation')).status, 404)
  assert.equal(index.initial, expected.initial)
  const doc = await json('~/v2/page/' + expected.target)
  assert.equal(index.revision, doc.revision)
  assert.deepEqual(
    doc.outline.map((h) => h.id),
    expected.headings,
  )
  assert.equal(
    (await json('~/v2/files?q=guide')).results[0].file,
    expected.target,
  )
  const b = await chromium.launch()
  t.after(() => b.close())
  const p = await b.newPage()
  await p.goto(url)
  await p.getByText('the second setup').click()
  await p.locator('figure svg').waitFor()
  assert.ok(p.url().endsWith(expected.target + '#setup-1'))
  await p.goto(url + expected.target + '#missing')
  await p.locator('article .missing').waitFor()
})
test('content cap, encoded paths and image response policy', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'wire-'))
  await writeFile(join(folder, 'Café #1.md'), 'match '.repeat(205))
  await writeFile(
    join(folder, 'test.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
  )
  const { server, url } = await start(folder)
  t.after(() => server.close())
  t.after(() => rm(folder, { recursive: true, force: true }))
  const image = await fetch(url + 'test%2Esvg')
  assert.match(image.headers.get('content-security-policy'), /sandbox/)
  assert.match(image.headers.get('content-type'), /image\/svg/)
  const res = await fetch(url + '~/page/' + encodeURIComponent('Café #1.md'))
  assert.equal(res.status, 200)
  const hits = await (await fetch(url + '~/search?q=match')).json()
  assert.equal(hits.length, 200)
  const v2 = await (await fetch(url + '~/v2/search?q=match')).json()
  assert.ok(v2.truncated)
  assert.equal(v2.results.length, 200)
})

test('file search drops stale replies and preserves early keyboard input', async (t) => {
  const { server, url } = await start(resolve('fixtures'))
  t.after(() => server.close())
  const b = await chromium.launch()
  t.after(() => b.close())
  const page = await b.newPage()
  await page.goto(url)
  await page.locator('article h1').waitFor()
  const input = page.getByRole('searchbox')
  await page.route('**/v2/files?*', async (route) => {
    const response = await route.fetch()
    await new Promise((resolve) => setTimeout(resolve, 150))
    await route.fulfill({ response })
  })
  const first = page.waitForRequest('**/v2/files?q=readme')
  await input.fill('readme')
  await first
  await input.fill('guide')
  await input.press('Enter')
  await page.waitForURL('**/notes/Guide.md')
  assert.equal(await page.locator('article h1').textContent(), 'Guide')
})

test('navigate to a specific match in a tilde folder and report skipped notes', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'hits-'))
  await mkdir(join(root, '~'))
  await writeFile(join(root, 'README.md'), '[Notes](~/notes.md)')
  await writeFile(join(root, 'bad.md'), Buffer.from([255]))
  await writeFile(
    join(root, '~/notes.md'),
    'First café\n\n' +
      'Paragraph.\n\n'.repeat(65) +
      '> [!NOTE]- Hidden\n> Second café',
  )
  const { server, url } = await start(root)
  const browser = await chromium.launch()
  t.after(async () => {
    await browser.close()
    await server.close()
    await rm(root, { recursive: true, force: true })
  })
  const page = await browser.newPage()
  await page.goto(url)
  await page.locator('article a').click()
  await page.locator('article p').first().waitFor()
  assert.equal((await fetch(url + '~/notes.md')).status, 200)
  assert.equal((await fetch(url + '~/v2/page/bad.md')).status, 422)
  await page.locator('label').filter({ hasText: 'Contents' }).click()
  await page.getByRole('searchbox').fill('café')
  await page.locator('#results a').nth(1).waitFor()
  assert.match(
    await page.locator('#results [role=status]').innerText(),
    /bad.md/,
  )
  await page.locator('#results a').nth(1).click()
  await page.locator('details[open] mark').waitFor()
  assert.equal(await page.locator('mark').innerText(), 'café')
  await page.waitForFunction(() => scrollY > 0)
})

test('only off-origin web links open isolated tabs', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'reader-links-'))
  const { server, url } = await start(root)
  const browser = await chromium.launch()
  t.after(async () => {
    await browser.close()
    await server.close()
    await rm(root, { recursive: true, force: true })
  })
  await writeFile(
    join(root, 'README.md'),
    [
      '# Start',
      '[Secure](https://external.invalid/site)',
      '[Plain](http://external.invalid/site)',
      '[Relative](//external.invalid/relative)',
      '[Mail](mailto:reader@example.org)',
      '[Here](#start)',
      '[Local](next.md)',
      '[Absolute](' + url + 'next.md)',
    ].join('\n\n'),
  )
  await writeFile(join(root, 'next.md'), '# Destination')
  const page = await browser.newPage()
  const context = page.context()
  await context.route('**://external.invalid/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'External' }),
  )
  await page.goto(url)
  const link = (name) =>
    page.locator('article').getByRole('link', { name, exact: true })
  await link('Secure').waitFor()
  const original = page.url()
  for (const name of ['Secure', 'Plain', 'Relative']) {
    const anchor = link(name)
    assert.equal(await anchor.getAttribute('target'), '_blank')
    assert.equal(await anchor.getAttribute('rel'), 'noopener noreferrer')
    const opened = context.waitForEvent('page')
    await anchor.click()
    const tab = await opened
    await tab.waitForLoadState()
    assert.equal(tab.url(), await anchor.evaluate((a) => a.href))
    assert.deepEqual(
      await tab.evaluate(() => [window.opener, document.referrer]),
      [null, ''],
    )
    await tab.close()
    assert.equal(page.url(), original)
  }
  for (const name of ['Mail', 'Here', 'Local', 'Absolute']) {
    assert.equal(await link(name).getAttribute('target'), null)
    assert.equal(await link(name).getAttribute('rel'), null)
  }
  assert.equal(
    await link('Mail').getAttribute('href'),
    'mailto:reader@example.org',
  )
  await link('Here').click()
  await page.waitForURL(original + '#start')
  await link('Local').click()
  await page.waitForURL(url + 'next.md')
  assert.equal(await page.locator('article h1').textContent(), 'Destination')
  assert.equal(context.pages().length, 1)
})
