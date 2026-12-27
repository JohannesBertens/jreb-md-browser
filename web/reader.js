const api = '/~/v2/'
let revision = 0
let pendingKeys = null
history.scrollRestoration = 'manual'
const article = document.querySelector('article')
const header = document.querySelector('main > header')
const graph = document.querySelector('#graph')
const editor = document
  .querySelector('#edit-template')
  .content.querySelector('dialog')
const tree = document.querySelector('#tree')
const finder = document.querySelector('#finder')
const input = finder.querySelector('input')
const results = document.querySelector('#results')
const outline = document.querySelector('#outline')
const backlinks = document.querySelector('#backlinks')
const button = document.querySelector('button[aria-controls=files]')
const narrow = matchMedia('(max-width: 720px)')
const encodePath = (path) =>
  path.split('/').map(encodeURIComponent).join('/').replace(/^~\//, '%7E/')
const isOpen = () => document.body.classList.contains('open')
let previous,
  timer,
  request = 0,
  selected = -1
function showFiles(open) {
  document.body.classList.toggle('open', open)
  button.setAttribute('aria-expanded', open)
}
showFiles(!narrow.matches)
button.onclick = () => {
  showFiles(!isOpen())
  if (isOpen()) input.focus()
}
narrow.onchange = () => showFiles(!narrow.matches)

function resultLink({ file, excerpt, start, end, revision }, index) {
  const a = document.createElement('a')
  a.href = '/' + encodePath(file)
  if (start !== undefined) a.search = `hit=${revision}-${start}-${end}`
  const name = document.createElement('strong')
  name.textContent = file.split('/').pop()
  a.append(name)
  const parent = file.slice(0, -name.textContent.length)
  for (const text of [parent, excerpt]) {
    if (!text) continue
    const detail = document.createElement('small')
    detail.textContent = text
    a.append(detail)
  }
  if (index !== undefined) a.id = 'match-' + index
  return a
}
function skippedWarning(skipped) {
  return skipped?.length
    ? ' · Skipped unreadable files (' +
        skipped.length +
        ') — ' +
        skipped.join(', ')
    : ''
}
function select(index) {
  const items = results.querySelectorAll('a')
  if (!items.length) return
  items[selected]?.classList.remove('selected')
  selected = (index + items.length) % items.length
  items[selected].classList.add('selected')
  input.setAttribute('aria-activedescendant', items[selected].id)
  items[selected].scrollIntoView({ block: 'nearest' })
}
async function lookup(params, route = 'search') {
  const response = await fetch(api + route + '?' + new URLSearchParams(params))
  if (!response.ok) throw Error()
  const data = await response.json()
  if (data.revision < revision) throw Error('Stale workspace')
  revision = data.revision
  return data
}
function search() {
  clearTimeout(timer)
  const current = ++request
  const query = input.value.trim()
  const content = finder.querySelector(':checked').value === 'content'
  input.placeholder = content ? 'Search contents' : 'Find files'
  input.setAttribute('aria-label', input.placeholder)
  input.removeAttribute('aria-activedescendant')
  pendingKeys = null
  selected = -1
  tree.hidden = !!query
  results.hidden = !query
  results.replaceChildren()
  if (!query) return
  const status = document.createElement('div')
  status.setAttribute('role', 'status')
  results.append(status)
  function display({ results: matches, truncated, skipped }) {
    if (current !== request) return
    const keys = pendingKeys
    pendingKeys = null
    if (!matches.length) {
      status.textContent =
        'No matches for “' + query + '”. ' + skippedWarning(skipped)
      const clear = document.createElement('button')
      clear.textContent = 'Clear search'
      clear.onclick = () => {
        input.value = ''
        search()
        input.focus()
      }
      status.append(clear)
      return
    }
    const unit = matches.length === 1 ? ' match' : ' matches'
    status.textContent =
      truncated && content ? 'First 200 matches' : matches.length + unit
    status.textContent += skippedWarning(skipped)
    results.append(...matches.map(resultLink))
    for (const key of keys ?? []) navigateResults(key)
  }
  pendingKeys = []
  status.textContent = 'Searching…'
  timer = setTimeout(
    async () => {
      try {
        const data = await lookup({ q: query }, content ? 'search' : 'files')
        display(data)
      } catch {
        if (current === request)
          status.textContent = 'Search unavailable. Try again.'
      }
    },
    content ? 180 : 0,
  )
}
input.oninput = search
finder.onchange = (e) => {
  if (e.target.type === 'radio') {
    search()
    input.focus()
  }
}
function navigateResults(key) {
  if (key === 'Enter')
    results.querySelectorAll('a')[Math.max(0, selected)]?.click()
  else if (key === 'ArrowDown') select(selected + 1)
  else select(Math.max(-1, selected - 1))
}
input.onkeydown = (event) => {
  if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
  event.preventDefault()
  if (pendingKeys) pendingKeys.push(event.key)
  else navigateResults(event.key)
}
document.addEventListener('keydown', (e) => {
  if (graph.open || editor.open) return
  if (
    e.key === '/' &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !e.target.closest('input,textarea,select,[contenteditable]')
  ) {
    e.preventDefault()
    previous = {
      focus: document.activeElement,
      open: isOpen(),
      y: scrollY,
      tree: tree.scrollTop,
    }
    outline.open = false
    showFiles(true)
    input.focus()
    input.select()
  }
  if (e.key === 'Escape') {
    if (outline.open) {
      outline.open = false
      outline.querySelector('summary').focus()
    } else if (
      previous ||
      input.value ||
      finder.contains(e.target) ||
      narrow.matches
    ) {
      e.preventDefault()
      input.value = ''
      search()
      showFiles(previous?.open ?? !narrow.matches)
      const focus = previous?.focus ?? button
      focus.focus({ preventScroll: true })
      if (previous) {
        tree.scrollTop = previous.tree
        scrollTo(0, previous.y)
      }
      previous = undefined
    }
  }
})
function buildOutline(headings) {
  if (headings.length < 2) return
  const list = outline.querySelector('div')
  const min = Math.min(...Array.from(headings, (h) => h.level))
  for (const heading of headings) {
    const link = document.createElement('a')
    link.href = '#' + encodeURIComponent(heading.id)
    link.textContent = heading.text
    link.style.paddingLeft = 1 + (heading.level - min) * 0.75 + 'rem'
    list.append(link)
  }
  outline.hidden = false
}
document.addEventListener('click', (e) => {
  if (!outline.contains(e.target) || e.target.closest('#outline a'))
    outline.open = false
})

function enableBacklinks(file) {
  backlinks.hidden = false
  const list = backlinks.querySelector('div')
  backlinks.ontoggle = async () => {
    if (!backlinks.open) return
    list.textContent = 'Finding references…'
    try {
      const { results: matches, skipped } = await lookup({ backlinks: file })
      list.replaceChildren(...matches.map((item) => resultLink(item)))
      if (!matches.length) list.textContent = 'No other documents link here.'
      list.append(skippedWarning(skipped))
    } catch {
      list.textContent = 'Could not load backlinks. Reopen to retry.'
    }
  }
}

const expanded = new Set()
try {
  for (const path of JSON.parse(sessionStorage.getItem('folders') || '[]'))
    expanded.add(path)
} catch {
  /* Reading still works with browser storage disabled. */
}
function remember() {
  history.replaceState(
    { ...history.state, y: scrollY, tree: tree.scrollTop },
    '',
  )
}
window.addEventListener('pagehide', remember)
document.addEventListener(
  'click',
  (event) => {
    if (event.target.closest('a[href]')) remember()
  },
  true,
)
function renderTree(files, active) {
  const folders = new Map([['', tree]])
  for (const file of files) {
    const parts = file.split('/')
    const name = parts.pop()
    let path = ''
    for (const part of parts) {
      const parent = folders.get(path)
      path += part + '/'
      if (!folders.has(path)) {
        const group = document.createElement('details')
        const key = path
        group.open = active.startsWith(path) || expanded.has(key)
        group.ontoggle = () => {
          if (group.open) expanded.add(key)
          else expanded.delete(key)
          try {
            sessionStorage.setItem('folders', JSON.stringify([...expanded]))
          } catch {
            /* Storage is optional. */
          }
        }
        const summary = document.createElement('summary')
        summary.textContent = part
        group.append(summary)
        parent.append(group)
        folders.set(path, group)
      }
    }
    const link = document.createElement('a')
    link.href = '/' + encodePath(file)
    link.textContent = name
    if (file === active) link.setAttribute('aria-current', 'page')
    folders.get(path).append(link)
  }
  tree.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
}

async function diagrams() {
  const blocks = article.querySelectorAll('pre > code.language-mermaid')
  if (!blocks.length) return
  await import('/~/mermaid.js')
  window.mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    themeVariables: {
      fontFamily: 'Sans, sans-serif',
      primaryColor: '#f4f1e9',
      primaryTextColor: '#302a22',
      primaryBorderColor: '#865312',
      lineColor: '#706555',
      secondaryColor: '#eddeb9',
      tertiaryColor: '#fffefa',
    },
    suppressErrorRendering: true,
  })
  const fit = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const wide = target.scrollWidth > target.clientWidth + 1
      target.tabIndex = wide ? 0 : -1
      target.parentElement.querySelector('figcaption').hidden = !wide
    }
  })
  for (const [i, block] of blocks.entries()) {
    try {
      const { svg } = await window.mermaid.render(
        'diagram' + i,
        block.textContent,
      )
      const figure = document.createElement('figure')
      figure.dataset.source = block.parentElement.dataset.source
      const viewport = document.createElement('div')
      viewport.className = 'diagram'
      viewport.innerHTML = svg
      const drawing = viewport.querySelector('svg')
      const width = drawing.viewBox.baseVal.width
      if (width) drawing.style.width = width + 'px'
      const caption = document.createElement('figcaption')
      caption.textContent = 'Scroll horizontally to see the full diagram'
      caption.hidden = true
      figure.append(viewport, caption)
      if (block.querySelector('mark')) figure.dataset.hit = ''
      block.parentElement.replaceWith(figure)
      fit.observe(viewport)
    } catch {
      block.parentElement.before(
        'Could not render this diagram. Showing its source.',
      )
    }
  }
}

// Keep fragment targets such as "links" and "images" without shadowing DOM APIs.
const form = document.createElement('form')
const reserved = new Set(
  [...document.querySelectorAll('[id]')].map((e) => e.id),
)
window.DOMPurify.addHook('uponSanitizeAttribute', (_, attr) => {
  if (attr.attrName !== 'id' && attr.attrName !== 'name') return
  const key = attr.attrValue
  if (key in document || key in form || reserved.has(key)) {
    attr.attrValue = 'user-content-' + key
  }
})

const fragmentWarning = document.createElement('p')
fragmentWarning.className = 'missing'
fragmentWarning.setAttribute('role', 'status')
function reveal(element, block = 'start') {
  for (
    let node = element.parentElement;
    node !== article;
    node = node.parentElement
  )
    if (node.tagName === 'DETAILS') node.open = true
  element.scrollIntoView({ block })
}
function currentFragment() {
  try {
    return decodeURIComponent(location.hash.slice(1))
  } catch {
    return ''
  }
}
function scrollToFragment() {
  fragmentWarning.remove()
  const key = currentFragment()
  if (!key) return
  for (const target of [key, 'user-content-' + key]) {
    const selector = CSS.escape(target)
    const element =
      article.querySelector('#' + selector) ||
      article.querySelector('a[name="' + selector + '"]')
    if (element) return reveal(element)
  }
  fragmentWarning.textContent = 'Section not found: ' + key
  article.prepend(fragmentWarning)
  fragmentWarning.scrollIntoView()
}
window.addEventListener('hashchange', scrollToFragment)

// Map document bytes to the rendered tops of visible Markdown blocks.
// Interpolate inside a wrapped paragraph or a tall block.
function scrollMap(length) {
  let points, raw
  new ResizeObserver(() => {
    points = null
  }).observe(article)
  return (value, axis) => {
    if (!points || raw !== article.classList.contains('raw')) {
      raw = article.classList.contains('raw')
      points = [[0, 0]]
      const inset = header.offsetHeight + 16
      for (const node of article.querySelectorAll('[data-source]')) {
        const offset = Number(node.dataset.source)
        const box = node.getBoundingClientRect()
        const y = box.top + scrollY - inset
        const last = points.at(-1)
        if (box.height && offset > last[0] && y > last[1])
          points.push([offset, y])
      }
      points.push([length, document.documentElement.scrollHeight])
    }
    const other = 1 - axis
    let low = 0,
      high = points.length - 1
    while (high - low > 1) {
      const mid = (low + high) >> 1
      if (points[mid][axis] <= value) low = mid
      else high = mid
    }
    const a = points[low],
      b = points[high]
    const fraction = (value - a[axis]) / (b[axis] - a[axis] || 1)
    return Math.round(a[other] + fraction * (b[other] - a[other]))
  }
}

// Only the browser opened from the terminal has a navigation stream.
function syncPage(file, length, map) {
  const endpoint = api + 'navigation'
  const client = crypto.randomUUID()
  const opened = length !== undefined
  let stream,
    timer,
    followed = false,
    lastY = scrollY,
    generation = 0
  function stop() {
    generation++
    clearTimeout(timer)
    timer = null
    stream?.close()
    stream = null
  }
  function send(offset) {
    const params = new URLSearchParams({
      file,
      fragment: currentFragment(),
      client,
    })
    if (offset !== undefined) params.set('offset', offset)
    return fetch(endpoint + '?' + params, {
      method: 'POST',
      mode: 'same-origin',
      referrerPolicy: 'origin',
    })
  }
  function follow(offset) {
    followed = true
    scrollTo(0, map(offset, 0))
    lastY = scrollY
  }
  async function connect(announce) {
    stop()
    lastY = scrollY
    const current = generation
    if (announce) {
      const response = await send()
      if (!response.ok || generation !== current) return
    }
    stream = new EventSource(endpoint)
    if (opened) share()
    stream.onmessage = ({ data }) => {
      const [{ file: next, fragment, offset }, sender] = JSON.parse(data)
      if (!next || sender === client) return
      if (editor.open) {
        if (next !== file)
          editor.querySelector('small').textContent =
            'Paired reader moved to ' + next + '. Finish editing to follow.'
        return
      }
      const hash = fragment ? '#' + encodeURIComponent(fragment) : ''
      if (next !== file) {
        stop()
        // A mirrored page must not send an older destination back on load.
        location.assign('/' + encodePath(next) + '?sync' + hash)
      } else {
        if (fragment !== currentFragment()) {
          remember()
          history.pushState(null, '', location.pathname + hash)
          if (hash) scrollToFragment()
          else scrollTo(0, 0)
          lastY = scrollY
        }
        if (map && offset !== null && !timer) follow(offset)
      }
    }
  }
  const mirrored = location.search === '?sync'
  if (mirrored)
    history.replaceState(history.state, '', location.pathname + location.hash)
  window.addEventListener('pagehide', stop)
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) connect(opened)
  })
  if (opened) window.addEventListener('hashchange', () => connect(true))
  connect(opened && !mirrored)
  function share() {
    if (editor.open || !stream || timer || lastY === scrollY) return
    timer = setTimeout(() => {
      timer = null
      if (editor.open || lastY === scrollY) return
      lastY = scrollY
      const bottom =
        scrollY + innerHeight >= document.documentElement.scrollHeight - 1
      send(bottom ? length : map(Math.max(0, scrollY), 1)).catch(() => {})
    }, 50)
  }
  if (opened) window.addEventListener('scroll', share)
  return {
    reflow() {
      lastY = scrollY
    },
    restore(restore) {
      if (followed) return
      restore()
      if (location.hash) lastY = scrollY
      else share()
    },
  }
}

async function read() {
  const index = await (await fetch(api + 'index')).json()
  revision = index.revision
  const { folder, files } = index
  document.querySelector('strong').textContent = folder || '/'
  const file = decodeURIComponent(location.pathname.slice(1)) || index.initial
  if (!file) {
    if (index.sync) syncPage('')
    article.textContent =
      'No Markdown files found. Add a .md file to this folder and refresh.'
    return
  }
  const path = encodePath(file)
  if (location.pathname === '/')
    history.replaceState(null, '', '/' + path + location.hash)
  document.title = file + ' · ' + folder
  document.querySelector('main header span').textContent = file.replaceAll(
    '/',
    '  /  ',
  )
  renderTree(files, file)
  const response = await fetch(api + 'page/' + path + location.search)
  if (!response.ok) {
    if (index.sync) syncPage(file)
    article.textContent =
      response.status === 422
        ? await response.text()
        : 'Could not open this file. Choose another file from the index.'
    return
  }
  const payload = await response.json()
  renderArticle(payload)
  if (index.edit) {
    const { enable } = await import('./edit.js')
    document.body.append(editor)
    enable(editor, index, path, payload, sanitize)
  }
  enableBacklinks(file)
  const openGraph = document.querySelector('#graph-open')
  openGraph.hidden = false
  openGraph.onclick = async () => {
    const { open } = await import('./graph.js')
    open(graph, file, encodePath)
  }
  const map = scrollMap(payload.length)
  const synced = index.sync && syncPage(file, payload.length, map)
  enableSource(payload.source, map, synced?.reflow)
  await restorePosition(synced?.restore)
}

function enableSource(source, map, reflow) {
  const toggle = document.querySelector('#raw')
  const pre = document.createElement('pre')
  pre.className = 'markdown-source'
  toggle.hidden = false
  let pinned = false,
    held = false,
    previousY,
    previewY
  function show() {
    const raw = pinned || held
    if (raw === article.classList.contains('raw')) return
    const y = scrollY
    const offset = map(y, 1)
    if (!pre.isConnected) {
      // Keep UTF-8 scroll anchors without creating a DOM node for every line.
      const encoder = new TextEncoder()
      let start = 0
      const chunks =
        source.length > 1024 * 1024
          ? /[\s\S]{1,2048}/gu
          : /(?:[^\n]*\n){1,16}|[^\n]+$/g
      for (const [chunk] of source.matchAll(chunks)) {
        const span = document.createElement('span')
        span.dataset.source = start
        span.textContent = chunk
        pre.append(span)
        start += encoder.encode(chunk).length
      }
      article.append(pre)
    }
    toggle.setAttribute('aria-pressed', String(raw))
    article.classList.toggle('raw', raw)
    if (raw) previousY = y
    scrollTo(0, !raw && y === previewY ? previousY : map(offset, 0))
    if (raw) previewY = scrollY
    reflow?.()
  }
  toggle.onclick = () => {
    pinned = !pinned
    show()
  }
  window.addEventListener('keydown', (e) => {
    if (
      editor.open ||
      graph.open ||
      e.key !== 'F2' ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.repeat ||
      e.target.closest('input,textarea,select,[contenteditable]')
    )
      return
    e.preventDefault()
    held = true
    show()
  })
  function release() {
    held = false
    show()
  }
  window.addEventListener('keyup', (e) => {
    if (e.key === 'F2') release()
  })
  window.addEventListener('blur', release)
  window.addEventListener(
    'hashchange',
    () => {
      pinned = false
      release()
    },
    true,
  )
}

function sanitize(html) {
  return window.DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['style', 'autofocus'],
  })
}

function renderArticle(payload) {
  revision = payload.revision
  article.replaceChildren(sanitize(payload.html))
  for (const link of article.querySelectorAll('a[href]')) {
    if (
      ['http:', 'https:'].includes(link.protocol) &&
      link.origin !== location.origin
    ) {
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
    }
  }
  for (const input of article.querySelectorAll('input')) input.disabled = true
  if (!article.textContent.trim() && !article.childElementCount)
    article.textContent = 'This file is empty.'
  buildOutline(payload.outline)
  if (window.hljs) highlightCode()
}

function highlightCode() {
  for (const code of article.querySelectorAll(
    'pre > code[class^="language-"]',
  )) {
    const language = code.className.slice(9)
    if (
      code.querySelector('mark') ||
      !window.hljs.getLanguage(language) ||
      language === 'mermaid'
    )
      continue
    code.innerHTML = window.hljs.highlight(code.textContent, {
      language,
    }).value
  }
}

async function restorePosition(synced) {
  const back =
    performance.getEntriesByType('navigation')[0]?.type === 'back_forward'
  const state = history.state
  const initialHash = location.hash
  const hit = location.search.startsWith('?hit=')
  if (!initialHash && !back && !hit) return diagrams()
  let interrupted = false
  const stop = () => {
    interrupted = true
  }
  const actions = ['wheel', 'touchstart', 'keydown', 'pointerdown']
  for (const action of actions)
    window.addEventListener(action, stop, { once: true })
  await diagrams()
  // A slow remote image must not hold up the reader.
  await Promise.race([
    Promise.allSettled([
      document.fonts.ready,
      ...Array.from(article.querySelectorAll('img'), (img) => img.decode()),
    ]),
    new Promise((resolve) => setTimeout(resolve, 500)),
  ])
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  )
  for (const action of actions) window.removeEventListener(action, stop)
  if (initialHash !== location.hash || interrupted) return
  const restore = () => {
    if (back && state?.y !== undefined) {
      tree.scrollTop = state.tree
      scrollTo(0, state.y)
    } else if (initialHash) scrollToFragment()
    else if (hit) {
      const match = article.querySelector('mark, figure[data-hit]')
      if (match) {
        reveal(match, synced ? 'start' : 'center')
        if (synced) scrollBy(0, -16)
      } else
        article.prepend('Search location unavailable. Run the search again.')
    }
  }
  if (synced) synced(restore)
  else restore()
}
read().catch((error) => {
  console.error(error)
  if (!article.childElementCount)
    article.textContent =
      'Could not load this page. Check the server and refresh.'
})
