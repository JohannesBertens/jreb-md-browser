const article = document.querySelector('article')
const tree = document.querySelector('#tree')
const button = document.querySelector('button')
const narrow = matchMedia('(max-width: 720px)')
function showFiles(open) {
  document.body.classList.toggle('open', open)
  button.setAttribute('aria-expanded', open)
}
showFiles(!narrow.matches)
button.onclick = () => showFiles(!document.body.classList.contains('open'))
narrow.onchange = () => showFiles(!narrow.matches)
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && narrow.matches) {
    showFiles(false)
    button.focus()
  }
})

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/')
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
        group.open = active.startsWith(path)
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
  for (const [i, block] of blocks.entries()) {
    try {
      const { svg } = await window.mermaid.render(
        'diagram' + i,
        block.textContent,
      )
      const figure = document.createElement('figure')
      figure.innerHTML = svg
      block.parentElement.replaceWith(figure)
    } catch {
      block.parentElement.before(
        'Could not render this diagram. Showing its source.',
      )
    }
  }
}

// Keep fragment targets such as "links" and "images" without shadowing DOM APIs.
const form = document.createElement('form')
const reserved = new Set(['files', 'tree'])
DOMPurify.addHook('uponSanitizeAttribute', (_, attr) => {
  if (attr.attrName !== 'id' && attr.attrName !== 'name') return
  const key = attr.attrValue
  if (key in document || key in form || reserved.has(key)) {
    attr.attrValue = 'user-content-' + key
  }
})

function scrollToFragment() {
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
      element.scrollIntoView()
      return
    }
  }
}
window.addEventListener('hashchange', scrollToFragment)

async function read() {
  const { folder, files } = await (await fetch('/~/index')).json()
  document.querySelector('strong').textContent = folder || '/'
  const file =
    decodeURIComponent(location.pathname.slice(1)) ||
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
  const response = await fetch('/~/page/' + path)
  if (!response.ok) {
    article.textContent =
      'Could not open this file. Choose another file from the index.'
    return
  }
  article.replaceChildren(
    DOMPurify.sanitize(await response.json(), {
      RETURN_DOM_FRAGMENT: true,
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
      FORBID_ATTR: ['style', 'autofocus'],
    }),
  )
  for (const input of article.querySelectorAll('input')) input.disabled = true
  if (!article.textContent.trim() && !article.childElementCount)
    article.textContent = 'This file is empty.'
  await diagrams()
  scrollToFragment()
}
read().catch((error) => {
  console.error(error)
  if (!article.childElementCount)
    article.textContent =
      'Could not load this page. Check the server and refresh.'
})
