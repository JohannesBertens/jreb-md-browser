import { posix } from 'node:path'
import { slug } from 'github-slugger'
import { parseDocument, isMap } from 'yaml'
import footnote from 'marked-footnote'
import { Marked } from 'marked'
import { gfmHeadingId } from 'marked-gfm-heading-id'
import hljs from 'highlight.js/lib/common'

// GitHub examples also use two-space continuation lines. Normalize only
// definition tokens, keeping fenced examples and the lexer offset intact.
const notes = footnote()
const definition = notes.extensions.find((ext) => ext.name === 'footnote')
const tokenize = definition.tokenizer
definition.tokenizer = function (source, tokens) {
  const block = /^\[\^[^\]\n]+\]:[^\n]*(?:\n {2,}[^\n]*)+/.exec(source)?.[0]
  if (!block || !/\n {2,3}\S/.test(block))
    return tokenize.call(this, source, tokens)
  const normalized = block.replace(/\n {2,3}(?=\S)/g, '\n    ')
  const token = tokenize.call(
    this,
    normalized + source.slice(block.length),
    tokens,
  )
  if (token)
    token.raw = source.slice(
      0,
      token.raw.length - (normalized.length - block.length),
    )
  return token
}
const parser = new Marked(notes, gfmHeadingId(), {
  renderer: {
    html({ text }) {
      // HTML ignores the closing slash on anchors, swallowing subsequent blocks.
      return text.replace(
        /^<a(\s+(?:name|id)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+?)\s*)\/>/i,
        '<a$1></a>',
      )
    },
    code({ text, lang }) {
      const language = lang?.split(/\s/)[0]
      if (!language || !hljs.getLanguage(language)) return false
      return (
        '<pre><code>' +
        hljs.highlight(text, { language }).value +
        '</code></pre>'
      )
    },
  },
})

export const markdown = /\.(md|markdown|mdown)$/i
const escape = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export const href = (file) =>
  '/' + file.split('/').map(encodeURIComponent).join('/')
const fold = (name) => name.normalize('NFC').toLowerCase()

// The lookup tables contain only files discovered by the directory walk.
export function catalog(paths) {
  const files = paths.filter((path) => markdown.test(path))
  const names = new Map()
  for (const path of paths) {
    for (const key of new Set([path, posix.basename(path)])) {
      for (const name of new Set([key, key.replace(markdown, '')])) {
        const index = (markdown.test(path) ? 'note:' : 'image:') + fold(name)
        if (!names.has(index)) names.set(index, new Set())
        names.get(index).add(path)
      }
    }
  }
  function resolve(from, reference, image) {
    if (!reference) return image ? [] : [from]
    if (
      reference.includes('\\') ||
      reference
        .split('/')
        .some((s) => s.startsWith('.') && s !== '.' && s !== '..')
    )
      return []
    const relative = posix.join(posix.dirname(from), reference)
    if (relative === '..' || relative.startsWith('../')) return []
    const targets = []
    if (!reference.startsWith('/')) targets.push(relative)
    targets.push(posix.normalize(reference).replace(/^\//, ''))
    const prefix = image ? 'image:' : 'note:'
    let fallback
    for (const target of targets) {
      const matches = [...(names.get(prefix + fold(target)) || [])].filter(
        (path) =>
          fold(path) === fold(target) ||
          fold(path.replace(markdown, '')) === fold(target),
      )
      const exact = matches.filter(
        (path) => path === target || path.replace(markdown, '') === target,
      )
      if (exact.length) return exact
      if (matches.length && !fallback) fallback = matches
    }
    if (fallback) return fallback
    if (reference.includes('/')) return []
    const candidates = [...(names.get(prefix + fold(reference)) || [])]
    const exact = candidates.filter((path) =>
      [
        posix.basename(path),
        posix.basename(path).replace(markdown, ''),
      ].includes(reference),
    )
    return exact.length ? exact : candidates
  }
  return { files, resolve }
}

function wiki({ text, image }, { file, library }) {
  const parts = text.split(/(?<!\\)\|/)
  const [name, ...section] = parts.shift().split(/(?<!\\)#/)
  const unquote = (s) => s.replace(/\\([#|\[\]\\])/g, '$1').trim()
  let target = unquote(name)
  try {
    target = decodeURIComponent(target)
  } catch {}
  const heading = unquote(section.join('#'))
  const label = escape(
    !image && parts.length ? unquote(parts.join('|')) : target || heading,
  )
  const fragment = heading ? '#' + encodeURIComponent(slug(heading)) : ''
  const matches = library.resolve(file, target, image)
  if (!matches.length)
    return `<span class="missing">${label} <small>(Missing: ${escape(target || heading)})</small></span>`
  if (matches.length > 1) {
    const choices = matches
      .map((path) => `<a href="${href(path) + fragment}">${escape(path)}</a>`)
      .join(' · ')
    return `<span class="choices">${label} <small>Choose a path: ${choices}</small></span>`
  }
  const url = href(matches[0])
  if (!image) return `<a href="${url + fragment}">${label}</a>`
  const width = /^[1-9]\d{0,4}$/.test(parts[0]) ? ` width="${parts[0]}"` : ''
  return `<img src="${url}" alt="${label}"${width}>`
}

parser.use({
  extensions: [
    {
      name: 'wiki',
      level: 'inline',
      start(src) {
        return src.search(/!?\[\[/)
      },
      tokenizer(src) {
        if (this.lexer.state.inLink || this.lexer.state.inRawBlock) return
        const match = /^(!?)\[\[((?:\\[^\n]|[^\\\]\n])+)\]\]/.exec(src)
        if (match)
          return {
            type: 'wiki',
            raw: match[0],
            image: !!match[1],
            text: match[2],
          }
      },
      renderer(token) {
        return wiki(token, this.parser.options)
      },
    },
  ],
  renderer: {
    blockquote(token) {
      const marker =
        /^\[!(note|tip|warning)\]([+-]?)[ \t]*([^\n]*)(?:\n|$)/i.exec(
          token.text,
        )
      if (!marker || token.tokens[0]?.type !== 'paragraph') return false
      const type = marker[1].toLowerCase()
      const title =
        type[0].toUpperCase() +
        type.slice(1) +
        (marker[3] ? ' — ' + escape(marker[3]) : '')
      const first = token.tokens[0]
      const rest = first.text.slice(marker[0].length)
      const body = token.tokens.slice(1)
      if (rest) {
        let skip = marker[0].length
        const tokens = first.tokens.flatMap((item) => {
          if (!skip) return [item]
          if (skip >= item.raw.length) {
            skip -= item.raw.length
            return []
          }
          const tail = item.raw.slice(skip)
          skip = 0
          return [{ type: 'text', text: tail, raw: tail }]
        })
        body.unshift({ ...first, tokens })
      }
      const content = this.parser.parse(body)
      if (marker[2])
        return `<details class="callout ${type}"${marker[2] === '+' ? ' open' : ''}><summary>${title}</summary>${content}</details>`
      return `<aside class="callout ${type}"><strong>${title}</strong>${content}</aside>`
    },
  },
})

export function render(source, file, library) {
  const header =
    /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(
      source.slice(0, 16385),
    )
  let properties = ''
  if (header && header[0].length <= 16384) {
    try {
      const doc = parseDocument(header[1], {
        schema: 'failsafe',
        stringKeys: true,
      })
      if (isMap(doc.contents) && !doc.errors.length && !doc.warnings.length) {
        const entries = Object.entries(doc.toJS({ maxAliasCount: 0 }))
        properties =
          '<details class="properties"><summary>Properties</summary><dl>' +
          entries
            .map(
              ([key, value]) =>
                `<dt>${escape(key)}</dt><dd>${escape(typeof value === 'string' ? value : JSON.stringify(value))}</dd>`,
            )
            .join('') +
          '</dl></details>'
        source = source.slice(header[0].length)
      }
    } catch {
      /* Invalid or cyclic YAML falls through to the literal block below. */
    }
    if (!properties && /^[^\n:]+:[ \t]/m.test(header[1])) {
      properties = '<pre><code>' + escape(header[0]) + '</code></pre>'
      source = source.slice(header[0].length)
    }
  }
  return properties + parser.parse(source, { file, library })
}
