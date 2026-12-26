const nativeApi = document.documentElement.dataset.api === 'v2'
const api = nativeApi ? '/~/v2/' : '/~/'
let revision = 0
let pendingKeys = null
history.scrollRestoration = 'manual'
const article = document.querySelector('article')
const tree = document.querySelector('#tree')
const finder = document.querySelector('#finder')
const input = finder.querySelector('input')
const results = document.querySelector('#results')
const outline = document.querySelector('#outline')
const backlinks = document.querySelector('#backlinks')
const button = document.querySelector('main button')
const narrow = matchMedia('(max-width: 720px)')
const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/')
const isOpen = () => document.body.classList.contains('open')
let files = [],
  previous,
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

function resultLink({ file, excerpt }, index) {
  const a = document.createElement('a')
  a.href = '/' + encodePath(file)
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
function rank(file, query) {
  const path = file.toLowerCase(),
    name = path.split('/').pop()
  if (name === query || name.replace(/\.[^.]+$/, '') === query) return 0
  if (name.startsWith(query)) return 1
  return path.includes(query) ? 2 : 3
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
  if (!nativeApi) return { results: data, truncated: data.length === 200 }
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
  function display(matches, truncated = false) {
    if (current !== request) return
    const keys = pendingKeys
    pendingKeys = null
    if (!matches.length) {
      status.textContent = 'No matches for “' + query + '”. '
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
    status.textContent =
      truncated && content
        ? 'First 200 matches'
        : matches.length + (matches.length === 1 ? ' match' : ' matches')
    results.append(...matches.map(resultLink))
    for (const key of keys ?? []) navigateResults(key)
  }
  if (content || nativeApi) {
    pendingKeys = []
    status.textContent = 'Searching…'
    timer = setTimeout(
      async () => {
        try {
          const data = await lookup({ q: query }, content ? 'search' : 'files')
          display(data.results, data.truncated)
        } catch {
          if (current === request)
            status.textContent = 'Search unavailable. Try again.'
        }
      },
      content ? 180 : 0,
    )
  } else {
    const term = query.toLowerCase()
    display(
      files
        .map((file) => ({ file, rank: rank(file, term) }))
        .filter((item) => item.rank < 3)
        .sort((a, b) => a.rank - b.rank),
    )
  }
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
  else
    select(
      key === 'ArrowDown' ? selected + 1 : selected < 0 ? -1 : selected - 1,
    )
}
input.onkeydown = (event) => {
  if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
  event.preventDefault()
  if (pendingKeys) pendingKeys.push(event.key)
  else navigateResults(event.key)
}
document.addEventListener('keydown', (e) => {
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
function buildOutline(outlineData) {
  const headings =
    outlineData ??
    article.querySelectorAll(':is(h1,h2,h3,h4,h5,h6)[id]:not([id=""])')
  if (headings.length < 2) return
  const list = outline.querySelector('div')
  const min = Math.min(
    ...Array.from(headings, (h) => h.level ?? Number(h.tagName[1])),
  )
  for (const heading of headings) {
    const link = document.createElement('a')
    link.href = '#' + encodeURIComponent(heading.id)
    link.textContent = heading.text ?? heading.textContent
    link.style.paddingLeft =
      1 + ((heading.level ?? Number(heading.tagName[1])) - min) * 0.75 + 'rem'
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
      const { results: matches } = await lookup({ backlinks: file })
      list.replaceChildren(...matches.map((item) => resultLink(item)))
      if (!matches.length) list.textContent = 'No other documents link here.'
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
DOMPurify.addHook('uponSanitizeAttribute', (_, attr) => {
  if (attr.attrName !== 'id' && attr.attrName !== 'name') return
  const key = attr.attrValue
  if (key in document || key in form || reserved.has(key)) {
    attr.attrValue = 'user-content-' + key
  }
})

const fragmentWarning = document.createElement('p')
fragmentWarning.className = 'missing'
fragmentWarning.setAttribute('role', 'status')
function scrollToFragment() {
  fragmentWarning.remove()
  if (!location.hash) return
  let key
  try {
    key = decodeURIComponent(location.hash.slice(1))
  } catch {
    return
  }
  for (const target of [key, 'user-content-' + key]) {
    const selector = CSS.escape(target)
    const element =
      article.querySelector('#' + selector) ||
      article.querySelector('a[name="' + selector + '"]')
    if (element) {
      for (
        let node = element.parentElement;
        node !== article;
        node = node.parentElement
      ) {
        if (node.tagName === 'DETAILS') node.open = true
      }
      element.scrollIntoView()
      return
    }
  }
  fragmentWarning.textContent = 'Section not found: ' + key
  article.prepend(fragmentWarning)
  fragmentWarning.scrollIntoView()
}
window.addEventListener('hashchange', scrollToFragment)

async function read() {
  const index = await (await fetch(api + 'index')).json()
  revision = index.revision ?? 0
  const folder = index.folder
  files = index.files
  document.querySelector('strong').textContent = folder || '/'
  const file =
    decodeURIComponent(location.pathname.slice(1)) ||
    index.initial ||
    files.find((path) => /^readme\.(md|markdown|mdown)$/i.test(path)) ||
    files[0]
  if (!file) {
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
  const response = await fetch(api + 'page/' + path)
  if (!response.ok) {
    article.textContent =
      'Could not open this file. Choose another file from the index.'
    return
  }
  const payload = await response.json()
  revision = payload.revision ?? revision
  article.replaceChildren(
    DOMPurify.sanitize(payload.html ?? payload, {
      RETURN_DOM_FRAGMENT: true,
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
      FORBID_ATTR: ['style', 'autofocus'],
    }),
  )
  for (const input of article.querySelectorAll('input')) input.disabled = true
  if (!article.textContent.trim() && !article.childElementCount)
    article.textContent = 'This file is empty.'
  if (window.hljs) {
    for (const code of article.querySelectorAll(
      'pre > code[class^="language-"]',
    )) {
      const language = code.className.slice(9)
      if (!window.hljs.getLanguage(language) || language === 'mermaid') continue
      code.innerHTML = window.hljs.highlight(code.textContent, {
        language,
      }).value
    }
  }
  buildOutline(payload.outline)
  enableBacklinks(file)
  const back =
    performance.getEntriesByType('navigation')[0]?.type === 'back_forward'
  const state = history.state
  const initialHash = location.hash
  let interrupted = false
  const stop = () => {
    interrupted = true
  }
  const actions = ['wheel', 'touchstart', 'keydown', 'pointerdown']
  if (initialHash || back)
    for (const action of actions)
      window.addEventListener(action, stop, { once: true })
  await diagrams()
  if (initialHash || back) {
    await Promise.allSettled([
      document.fonts.ready,
      ...Array.from(article.querySelectorAll('img'), (img) => img.decode()),
    ])
    // Mermaid captions depend on the first ResizeObserver layout pass.
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
    for (const action of actions) window.removeEventListener(action, stop)
    if (initialHash !== location.hash || interrupted) return
    if (back && state?.y !== undefined) {
      tree.scrollTop = state.tree
      scrollTo(0, state.y)
    } else scrollToFragment()
  }
}
read().catch((error) => {
  console.error(error)
  if (!article.childElementCount)
    article.textContent =
      'Could not load this page. Check the server and refresh.'
})
