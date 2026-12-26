import { Parser } from 'htmlparser2'
import { href, render } from './markdown.js'

// Index the same rendered links as the reader, without storing HTML or markup.
function extract(html, file) {
  const base = new URL(href(file), 'http://reader.local')
  const links = new Map()
  let text = '',
    hidden = 0,
    ambiguous = 0
  const blocks = new Set([
    'p',
    'li',
    'br',
    'div',
    'summary',
    'td',
    'th',
    'dt',
    'dd',
    'pre',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
  ])
  new Parser({
    onopentag(name, attrs) {
      if (hidden || ['style', 'script', 'template'].includes(name)) {
        hidden++
        return
      }
      if (ambiguous || attrs.class === 'choices') ambiguous++
      if (blocks.has(name)) text += '\n'
      if (name === 'img' && attrs.alt) text += attrs.alt
      if (name !== 'a' || !attrs.href || ambiguous) return
      try {
        const target = new URL(attrs.href, base)
        const path = decodeURIComponent(target.pathname.slice(1))
        if (target.origin === base.origin && path !== file && !links.has(path))
          links.set(path, text.length)
      } catch {}
    },
    ontext(value) {
      if (!hidden) text += value
    },
    onclosetag(name) {
      if (hidden) {
        hidden--
        return
      }
      if (ambiguous) ambiguous--
      if (blocks.has(name)) text += '\n'
    },
  }).end(html)
  return { text, links }
}

function excerpt(text, at, size) {
  const before = text
    .slice(Math.max(0, at - 95), at)
    .split(/(?<=[.!?])\s+|\n/)
    .pop()
  const after = text
    .slice(at + size, at + size + 120)
    .split(/(?<=[.!?])\s+|\n/)[0]
  return (before + text.slice(at, at + size) + after)
    .replace(/\s+/g, ' ')
    .trim()
}

export function createIndex(scan, metadata, read) {
  let cache = new Map(),
    inventory = '',
    running
  async function refresh() {
    const library = await scan()
    const next = new Map()
    const queue = library.files.values()
    // A rename can change an otherwise untouched wiki link's destination.
    const reuse = inventory === library.inventory
    async function worker() {
      for (const path of queue) {
        try {
          const stamp = await metadata(path)
          let entry = reuse && cache.get(path)
          if (!entry || stamp !== entry.stamp) {
            const html = render(await read(path), path, library)
            entry = { stamp, ...extract(html, path) }
          }
          next.set(path, entry)
        } catch {
          /* Files can disappear during a scan. */
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))
    cache = next
    inventory = library.inventory
    return library.files
  }
  return async (query, target) => {
    running ??= refresh().finally(() => {
      running = undefined
    })
    const files = await running
    if (target && !cache.has(target)) return []
    const results = []
    const term = query.toLowerCase()
    for (const file of files) {
      const entry = cache.get(file)
      if (!entry) continue
      const { text, links } = entry
      if (target) {
        if (links.has(target))
          results.push({ file, excerpt: excerpt(text, links.get(target), 0) })
      } else if (term) {
        const lower = text.toLowerCase()
        let at = 0
        while ((at = lower.indexOf(term, at)) !== -1) {
          results.push({ file, excerpt: excerpt(text, at, term.length) })
          if (results.length >= 200) return results
          at += term.length
        }
      }
    }
    return results
  }
}
