import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, render } from '../markdown.js'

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
