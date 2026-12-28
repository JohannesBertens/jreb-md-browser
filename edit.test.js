import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { chromium } from 'playwright'
import { start } from './tests/launcher.js'

test('local editing, conditional saves, preview, discard and conflict recovery', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'edit-'))
  const note = join(root, 'README.md')
  await writeFile(note, '# Hello\r\n\r\nold')
  await writeFile(join(root, 'Guide.md'), '# Guide')
  const browser = await chromium.launch()
  const { url, server } = await start(root, ['--edit'])
  const read = await start(root)
  t.after(async () => {
    await browser.close()
    await read.server.close()
    await server.close()
    await rm(root, { recursive: true, force: true })
  })
  const cli = spawnSync(
    process.env.MD_BINARY || 'target/release/md-explorer',
    ['web', '--edit', '--lan'],
    { timeout: 2000 },
  )
  assert.match(cli.stderr.toString(), /cannot be combined/)
  const api = url + '~/v2/'
  const endpoint = api + 'edit/README.md'
  const { edit } = await (await fetch(api + 'index')).json()
  const { tag } = await (await fetch(api + 'page/README.md')).json()
  assert.ok(tag && edit)
  const headers = {
    'X-MD-Edit': edit,
    Origin: new URL(url).origin,
    'If-Match': tag,
  }
  const put = async (patch = {}, body = 'bad', target = endpoint) =>
    (
      await fetch(target, {
        method: 'PUT',
        body,
        headers: { ...headers, ...patch },
      })
    ).status
  assert.equal(await put({ Origin: 'https://example.org' }), 403)
  assert.equal(await put({ 'X-MD-Edit': '' }), 403)
  assert.equal(await put({ 'If-Match': '*' }), 412)
  assert.equal(await put({}, 'x'.repeat(1048577)), 413)
  assert.equal(await put({}, 'x', read.url + '~/v2/edit/README.md'), 403)
  assert.equal(await put({}, 'x', api + 'edit/..%2FREADME.md'), 404)
  assert.equal(await put({}, 'x', api + 'edit/new.md'), 404)
  assert.equal(
    (
      await fetch(endpoint, {
        method: 'PUT',
        headers: { Origin: headers.Origin, 'X-MD-Edit': edit },
      })
    ).status,
    428,
  )
  const a = await browser.newPage()
  const b = await browser.newPage({ viewport: { width: 375, height: 720 } })
  for (const p of [a, b]) {
    p.setDefaultTimeout(5000)
    await p.goto(url)
    await p.click('#edit')
    assert.equal(await p.inputValue('#editor textarea'), '# Hello\n\nold')
    await p.fill(
      '#editor textarea',
      '# New 📝\n\n[[Guide]]\n\n<script>alert(1)</script>',
    )
  }
  await a.waitForSelector('#editor article h1:text("New")')
  const left = await a.locator('#editor textarea').boundingBox()
  const right = await a.locator('.draft-preview').boundingBox()
  assert.ok(left.x + left.width <= right.x && left.y === right.y)
  assert.ok(await a.locator('#editor textarea').isEditable())
  assert.ok(await b.locator('.draft-preview').isHidden())
  await b.click('#preview')
  await b.waitForSelector('#editor article h1:text("New")')
  assert.ok(await b.locator('#editor textarea').isHidden())
  await b.click('#preview')
  await a.click('#preview')
  assert.ok(await a.locator('#editor textarea').isHidden())
  assert.equal(await a.locator('#editor article script').count(), 0)
  assert.equal(await readFile(note, 'utf8'), '# Hello\r\n\r\nold')
  await a.click('#preview')
  const source = await a.inputValue('#editor textarea')
  await a.fill('#editor textarea', '# Outdated')
  await a.fill(
    '#editor textarea',
    '# Long draft\n\n' + 'Paragraph\n\n'.repeat(120),
  )
  await a.waitForSelector('#editor article h1:text("Long draft")')
  await a.locator('#editor textarea').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await a.waitForFunction(
    () => document.querySelector('.draft-preview').scrollTop > 0,
  )
  await a.setViewportSize({ width: 540, height: 720 })
  await a.locator('.draft-preview').waitFor({ state: 'hidden' })
  await a.setViewportSize({ width: 1280, height: 720 })
  await a.waitForSelector('#editor article h1:text("Long draft")')
  await a.fill('#editor textarea', source)
  await a.press('#editor textarea', 'Control+s')
  await a.waitForSelector('main article h1:text("New")')
  assert.equal(
    await readFile(note, 'utf8'),
    '# New 📝\r\n\r\n[[Guide]]\r\n\r\n<script>alert(1)</script>',
  )
  await b.fill('#editor textarea', 'Stale')
  await b.click('#save')
  await b.waitForSelector('#copy-draft')
  assert.match(await b.textContent('#editor small'), /Changed on disk/)
  assert.equal(await b.inputValue('#editor textarea'), 'Stale')
  b.once('dialog', (d) => d.dismiss())
  await b.click('#cancel-edit')
  assert.equal(await b.inputValue('#editor textarea'), 'Stale')
  b.once('dialog', (d) => d.accept())
  await b.click('#reload-disk')
  await b.waitForSelector('main article h1:text("New")')
  await b.click('#edit')
  await b.fill('#editor textarea', '# Updated')
  await b.click('#save')
  for (const p of [a, b])
    await p.waitForSelector('main article h1:text("Updated")')
  assert.equal(await readFile(note, 'utf8'), '# Updated')
})
