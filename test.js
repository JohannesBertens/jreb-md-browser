import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { start } from './tests/launcher.js'

test('read a folder in Chromium', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'jreb-'))
  const root = join(temp, 'notes')
  await mkdir(join(root, 'sub'), { recursive: true })
  await writeFile(join(temp, 'secret.md'), 'private')
  if (process.platform !== 'win32')
    await symlink(join(temp, 'secret.md'), join(root, 'link.md'))
  await mkdir(join(temp, 'outside'))
  await writeFile(join(temp, 'outside', 'secret.md'), 'private')
  await symlink(join(temp, 'outside'), join(root, 'link'), 'junction')
  await writeFile(join(root, '.hidden.md'), 'private')
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const { server, url } = await start(root)
  t.after(() => server.close())
  t.after(() => rm(temp, { recursive: true, force: true }))
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', console.error)
  await page.goto(url)
  await page.getByText(/No Markdown/).waitFor()
  for (const path of [
    '~/page/link.md',
    '~/page/link/secret.md',
    '~/page/.hidden.md',
    '~/page/%2e%2e%2fsecret.md',
    'secret.md.txt',
  ]) {
    assert.equal((await fetch(url + path)).status, 404)
  }
  await writeFile(
    join(root, 'README.md'),
    `# Notes

[Next](sub/My%20note.md#read-me)

- [x] Done
An example[^1].

[^1]: Read this footnote.

\`\`\`js
const data = 42
\`\`\`

|A|B|
|-|-|
|x|y|

\`\`\`mermaid
flowchart LR
 A --> B
\`\`\`

\`\`\`mermaid
broken
\`\`\``,
  )
  await writeFile(
    join(root, 'sub', 'My note.md'),
    `## Read me

[![sample](../sample.svg)](https://www.youtube.com/watch?v=example)

<script>alert(1)</script><img onerror="alert(1)">`,
  )
  await writeFile(
    join(root, 'sample.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"/>',
  )
  await page.reload()
  await page.locator('figure svg').waitFor()
  await page.getByText(/Could not render/).waitFor()
  assert.equal(await page.locator('td').count(), 2)
  assert.ok(await page.getByRole('checkbox').isChecked())
  assert.ok(await page.locator('sup').count())
  assert.ok(await page.locator('pre .hljs-keyword').count())
  await page.getByText('Next').click()
  await page.locator('h2#read-me').waitFor()
  assert.ok(page.url().endsWith('My%20note.md#read-me'))
  assert.equal(await page.locator('[aria-current]').innerText(), 'My note.md')
  assert.equal(await page.locator('article script,[onerror]').count(), 0)
  await page.waitForFunction(() => document.images[0]?.naturalWidth === 12)
  assert.equal(
    await page.locator('article a:has(img)').getAttribute('href'),
    'https://www.youtube.com/watch?v=example',
  )
  await page.setViewportSize({ width: 375, height: 720 })
  await page.locator('nav').waitFor({ state: 'hidden' })
  await page.locator('button').click()
  await page.locator('nav').waitFor()
  await page.goBack()
  await page.locator('h1').waitFor()
})

test('named anchors, reserved fragments and footnote continuation lines', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'jreb-markup-'))
  await writeFile(
    join(root, 'README.md'),
    `[Links](#links) [Images](#images) [Code](#code)

${'Paragraph.\n\n'.repeat(30)}
<a name="links"/>

## Links

<a name="images"/>

## Images

<a name="code"/>

## Code examples

* Asterisk
- Minus
+ Plus

\`\`\`text
[^a]: Example
  Indented
\`\`\`

Text[^a] and more[^note].

[^a]: First line.${'  '}
  Second line.
[^note]:
    Named note.

${'End.\n\n'.repeat(30)}`,
  )
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const { server, url } = await start(root)
  t.after(() => server.close())
  t.after(() => rm(root, { recursive: true, force: true }))
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.goto(url + 'README.md#images')
  await page.waitForFunction(
    () =>
      document.querySelector('h2:nth-of-type(2)')?.getBoundingClientRect().top <
      80,
  )
  for (const name of ['Links', 'Images', 'Code']) {
    await page.getByRole('link', { name, exact: true }).click()
    await page.waitForFunction((name) => {
      const heading = Array.from(document.querySelectorAll('h2')).find((h) =>
        h.textContent.startsWith(name),
      )
      const top = heading.getBoundingClientRect().top
      return top >= 0 && top < 80
    }, name)
  }
  const bullets = page.locator('article > ul > li')
  assert.deepEqual(await bullets.allTextContents(), [
    'Asterisk',
    'Minus',
    'Plus',
  ])
  const positions = await bullets.evaluateAll((items) =>
    items.map((item) => ({
      marker: getComputedStyle(item).listStyleType,
      left: item.offsetLeft,
      top: item.offsetTop,
      height: item.offsetHeight,
    })),
  )
  for (const [i, item] of positions.entries()) {
    assert.equal(item.marker, 'disc')
    assert.equal(item.left, positions[0].left)
    if (i) {
      const previous = positions[i - 1]
      const gap = item.top - previous.top - previous.height
      assert.ok(gap >= 0 && gap < 6)
    }
  }
  assert.equal(await page.locator('a h2').count(), 0)
  assert.equal(await page.locator('article sup').count(), 2)
  assert.equal(await page.locator('.footnotes li').count(), 2)
  assert.equal(await page.locator('#footnote-a br').count(), 1)
  assert.match(await page.locator('#footnote-note').innerText(), /Named note/)
  assert.match(await page.locator('pre').textContent(), /Example\n  Indented/)
})
