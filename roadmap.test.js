import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  rename,
  readdir,
  readFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { catalog, render } from './markdown.js'
import { start } from './server.js'

test('wiki paths, escapes and bounded front matter', () => {
  const library = catalog([
    'a/Note.md',
    'Note.md',
    'b/Note.md',
    'a/Café #1.md',
    'b/lone.md',
    'a/x.png',
  ])
  const parse = (source) => render(source, 'a/Home.md', library)
  assert.match(parse('[[Note]]'), /href="\/a\/Note.md"/)
  assert.match(parse('[[/Note]]'), /href="\/Note.md"/)
  assert.match(parse('[[lone]]'), /href="\/b\/lone.md"/)
  assert.match(parse('[[b/Note]]'), /href="\/b\/Note.md"/)
  assert.match(
    parse('[[Café \\#1#Go here|Title]]'),
    /Caf%C3%A9%20%231.md#go-here">Title/,
  )
  assert.match(parse('[[Café %231]]'), /Caf%C3%A9%20%231.md/)
  assert.match(parse('![[x.png|93]]'), /width="93"/)
  assert.doesNotMatch(
    parse('\\[[Note]] and `[[Note]]`\n\n```\n[[Note]]\n```'),
    /<a /,
  )
  for (const name of ['../../Note', '.hidden', 'node_modules/Note', 'link'])
    assert.match(parse('[[' + name + ']]'), /missing/)
  for (const source of [
    '---\nnot: [valid\n---',
    '---\njust prose\n---',
    '---\nkey: ' + 'x'.repeat(17000) + '\n---',
    'Intro\n\n---\nkey: here\n---',
  ])
    assert.doesNotMatch(parse(source), /class="properties"/)
  assert.match(parse('---\nkey: [bad\n---'), /bad/)
  assert.match(parse('---\n\n***\n\n___'), /<hr>\s*<hr>\s*<hr>/)
  assert.match(parse('> [!something] Hi'), /<blockquote>/)
})

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'reader-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const save = (file, source) => writeFile(join(root, file), source)
  for (const dir of ['api', 'web', 'notes']) await mkdir(join(root, dir))
  await save('api/deploy.md', '# API release\n\nCheck [[notes/Plan]].')
  await save(
    'web/deploy.md',
    '# Web release\n\nRead [the plan](../notes/Plan.md) before publishing.',
  )
  await save('Deployment.md', '# Deployment')
  await save(
    'notes/icon.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"><rect width="300" height="80" fill="green"/></svg>',
  )
  await save(
    'README.md',
    '# Project\n\nSee [[notes/Plan#Steps-1|Final steps]].\n\n[[deploy]]\n\n[[Missing|Old page]]',
  )
  await save(
    'notes/Plan.md',
    `---
author: Jane
tags: [operations, deployment]
---

# Plan

> [!NOTE]
> **Read** this [[Deployment]].

> [!TIP]- Rollback
> Try this first.
> - item
>   - nested

> [!WARNING]+
> Check the backup.

![[icon.svg|140]]

## Steps

\`\`\`mermaid
flowchart TD
 A --> B --> C --> D --> E --> F
\`\`\`

## Steps

A unique needle &lt;img src=x&gt; in the text.

[Go home](../README.md)

${'More paragraphs.\n\n'.repeat(35)}`,
  )
  const { server, url } = await start(root)
  t.after(() => server.close())
  return { root, url, save }
}
test('content cache refreshes modified, renamed and deleted notes', async (t) => {
  const { root, url, save } = await setup(t)
  const lookup = async (q) => (await fetch(url + '~/search?' + q)).json()
  assert.deepEqual(
    (await lookup('backlinks=notes/Plan.md')).map((x) => x.file).sort(),
    ['README.md', 'api/deploy.md', 'web/deploy.md'],
  )
  assert.equal((await lookup('backlinks=api/deploy.md')).length, 0)
  assert.equal((await lookup('q=unique%20needle')).length, 1)
  await save('notes/Plan.md', 'Changed text')
  assert.equal((await lookup('q=needle')).length, 0)
  await rename(join(root, 'notes/Plan.md'), join(root, 'notes/New.md'))
  assert.equal((await lookup('backlinks=notes/Plan.md')).length, 0)
  assert.equal((await lookup('q=changed'))[0].file, 'notes/New.md')
  await rm(join(root, 'notes/New.md'))
  assert.deepEqual(await lookup('q=changed'), [])
})
for (const width of [1440, 390])
  test('offline project and notes at ' + width, async (t) => {
    const { url, root } = await setup(t)
    async function snapshot() {
      const files = (
        await readdir(root, { recursive: true, withFileTypes: true })
      ).filter((e) => e.isFile())
      return Promise.all(
        files.map((e) => readFile(join(e.parentPath, e.name), 'utf8')),
      )
    }
    const before = await snapshot()
    const browser = await chromium.launch()
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) => {
      if (route.request().url().startsWith(url)) return route.continue()
      errors.push(route.request().url())
      return route.abort()
    })
    page.setDefaultTimeout(4500)
    await page.goto(url)
    await page.locator('h1').waitFor()
    const key = (k) => page.keyboard.press(k)
    assert.equal(await page.locator('.choices a').count(), 2)
    assert.match(
      await page.locator('.missing').innerText(),
      /Old page.*Missing/,
    )
    const first = page.getByText('Final steps')
    await first.focus()
    await key('/')
    const input = page.getByRole('searchbox')
    await input.fill('unknown')
    await page.getByText('Clear search').click()
    await key('Escape')
    assert.ok(await first.evaluate((el) => document.activeElement === el))
    await key('/')
    await input.fill('deploy')
    const results = page.locator('#results a')
    assert.equal(await results.count(), 3)
    assert.match(await results.nth(1).innerText(), /web\//)
    await key('ArrowDown')
    await key('ArrowDown')
    await key('Enter')
    await page.getByText('Web release', { exact: true }).waitFor()
    assert.equal(await page.locator('nav').isVisible(), width > 720)
    assert.ok(
      await page
        .locator('nav details:has([aria-current])')
        .evaluate((e) => e.open),
    )
    await page.getByText('the plan').click()
    await page.locator('figure svg').waitFor()
    await page.locator('.properties summary').click()
    assert.match(await page.locator('.properties').innerText(), /Jane/)
    await page.locator('.properties summary').click()
    assert.equal(await page.locator('.note strong').count(), 2)
    await page.locator('.tip summary').focus()
    await key('Enter')
    await page.locator('.tip li li').waitFor()
    assert.equal(await page.locator('.warning').evaluate((el) => el.open), true)
    assert.equal(
      await page.locator('article img').evaluate((img) => img.width),
      140,
    )
    assert.ok(await page.evaluate(() => document.fonts.check('16px Source')))
    await page.locator('#outline summary').focus()
    await key('Enter')
    await key('Tab')
    await key('Tab')
    await key('Tab')
    await key('Enter')
    await page.waitForURL('**/Plan.md#steps-1')
    const target = page.locator('#steps-1')
    const atHeading = () =>
      page.waitForFunction(
        () =>
          Math.abs(
            document.querySelector('#steps-1')?.getBoundingClientRect().top -
              16,
          ) < 3,
      )
    await atHeading()
    await page.reload()
    await page.locator('figure svg').waitFor()
    await atHeading()
    await page.getByText('Go home').click()
    await page.locator('h1#project').waitFor()
    await page.goBack()
    await page.locator('figure svg').waitFor()
    await atHeading()
    assert.ok(await target.isVisible())
    await key('/')
    await page.getByText('Contents', { exact: true }).click()
    await input.fill('needle')
    await results.first().waitFor()
    assert.match(await results.first().innerText(), /<img src=x>/)
    assert.equal(await results.locator('img').count(), 0)
    await key('Escape')
    await page.locator('#backlinks summary').click()
    await page.locator('#backlinks a').first().waitFor()
    assert.equal(await page.locator('#backlinks a').count(), 3)
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    )
    assert.deepEqual(errors, [])
    assert.deepEqual(await snapshot(), before)
  })

test('keyboard tree navigation and restoring expanded folders', async (t) => {
  const { url } = await setup(t)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.goto(url)
  const summary = page.locator('#tree summary').filter({ hasText: 'api' })
  await summary.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  assert.equal(
    await page.evaluate(() => document.activeElement.textContent),
    'deploy.md',
  )
  await page.keyboard.press('Enter')
  await page.locator('#api-release').waitFor()
  await page.getByText('notes/Plan', { exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.locator('article h1#plan').waitFor()
  assert.ok(await summary.evaluate((el) => el.parentElement.open))
  await page.goBack()
  await page.locator('#api-release').waitFor()
  assert.ok(await summary.evaluate((el) => el.parentElement.open))
})
