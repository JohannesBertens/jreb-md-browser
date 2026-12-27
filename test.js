import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  copyFile,
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  symlink,
} from 'node:fs/promises'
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
  await copyFile(
    new URL('./tests/fixtures/sanitization.txt', import.meta.url),
    join(root, 'sub', 'My note.md'),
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
  const raw = page.getByRole('button', { name: 'Raw' })
  await raw.click()
  assert.equal(await raw.getAttribute('aria-pressed'), 'true')
  assert.match(
    await page.locator('.markdown-source').textContent(),
    /<script>alert/,
  )
  assert.equal(await page.locator('article script,[onerror]').count(), 0)
  assert.equal(await page.locator('article h2').isVisible(), false)
  await raw.click()
  await page.keyboard.down('F2')
  await page.locator('.markdown-source').waitFor()
  await page.keyboard.up('F2')
  await page.locator('article h2').waitFor()
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  )
  await page.getByRole('button', { name: 'Toggle files' }).click()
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
      const header = document
        .querySelector('main header')
        .getBoundingClientRect()
      return (
        header.top === 0 && top >= header.bottom && top < header.bottom + 40
      )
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
  assert.match(await page.locator('pre').textContent(), /Example\n {2}Indented/)
})

test('sticky reader controls and local graph navigation', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'jreb-graph-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(
    join(root, 'README.md'),
    '# Home\n\n[[Guide]] [[Guide]] [extra](New%20file.md)\n\n' +
      'Paragraph.\n\n'.repeat(80) +
      '## Last heading\n\n' +
      'Tail.\n\n'.repeat(50),
  )
  await writeFile(join(root, 'Guide.md'), '# Guide\n\n[[README]] [[Deep]]')
  await writeFile(join(root, 'New file.md'), '# Destination')
  await writeFile(join(root, 'Incoming.md'), '[[README]]')
  await writeFile(join(root, 'Deep.md'), '# Expanded')
  await mkdir(join(root, 'Team', 'Loose'), { recursive: true })
  await writeFile(join(root, 'Team', 'Loose', 'ReadMe.md'), '# Loose')
  const { server, url } = await start(root)
  t.after(() => server.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const p = await browser.newPage()
  p.setDefaultTimeout(5000)
  await p.goto(url)
  await p.locator('article h1').waitFor()
  const header = p.locator('main header')
  const open = p.getByRole('button', { name: 'Link graph' })
  const rows = p.locator('#graph-list a')
  for (const width of [1240, 375]) {
    await p.setViewportSize({ width, height: 720 })
    await p
      .locator('nav')
      .waitFor({ state: width < 720 ? 'hidden' : 'visible' })
    await p.evaluate(() => scrollTo(0, 800))
    assert.equal((await header.boundingBox()).y, 0)
    assert.equal(await p.locator('main header span').textContent(), 'README.md')
    // Click the sticky control without Playwright auto-centering it.
    const box = await open.boundingBox()
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await p.getByText('3 notes', { exact: true }).waitFor()
    assert.equal(await rows.count(), 3)
    assert.equal(await p.locator('.graph-plot circle').count(), 4)
    const cx = () =>
      p.locator('.graph-plot a').nth(1).locator('circle').getAttribute('cx')
    const startX = await cx()
    await p.locator('.graph-plot').hover()
    for (const delta of [-100, 100]) {
      await p.mouse.wheel(0, delta)
      await p.waitForFunction(
        ([start, zoomingIn]) => {
          const circles = document.querySelectorAll('.graph-plot circle')
          const x = Number(circles[1].getAttribute('cx'))
          return zoomingIn ? x > start : Math.abs(x - start) < 0.01
        },
        [Number(startX), delta < 0],
      )
    }
    await p.getByLabel('Zoom in').click()
    assert.notEqual(await cx(), startX)
    await p.getByRole('button', { name: 'Fit' }).click()
    assert.equal(await cx(), startX)
    await p.getByLabel('Expand Guide.md').click()
    await p
      .locator('#graph-list')
      .getByText('Deep.md', { exact: true })
      .waitFor()
    assert.equal(await rows.count(), 4)
    await p.getByLabel('Graph scope').selectOption('in')
    await p.getByText('2 notes', { exact: true }).waitFor()
    assert.deepEqual(await rows.allTextContents(), ['Guide.md', 'Incoming.md'])
    await p.getByLabel('Graph scope').selectOption('folder')
    await p.getByText('5 notes', { exact: true }).waitFor()
    await p.getByLabel('Filter graph').fill('loose')
    await p.getByText('1 note', { exact: true }).waitFor()
    assert.equal(await rows.first().textContent(), 'Team/Loose')
    assert.equal(
      await rows.first().getAttribute('href'),
      '/Team/Loose/ReadMe.md',
    )
    assert.equal(
      await p.locator('.graph-plot .other text').textContent(),
      'Loose',
    )
    assert.equal(
      await p.locator('#graph-name').textContent(),
      root.split(/[\\/]/).pop(),
    )
    await p.keyboard.press('Escape')
    await p.locator('#graph').waitFor({ state: 'hidden' })
    assert.equal(await p.evaluate(() => scrollY), 800)
  }
  await open.click()
  await p.locator('.graph-plot a[href="/New%20file.md"] circle').click()
  await p.getByRole('heading', { name: 'Destination' }).waitFor()
  assert.ok(p.url().endsWith('New%20file.md'))
})
