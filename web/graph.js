// Layout and link resolution belong to reader-core. Only the viewport is local.
const icons = { incoming: '↙', outgoing: '↗', both: '↔', other: '·' }
const svg = (tag, attrs) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  return node
}

export function open(dialog, file, encodePath) {
  const find = (s) => dialog.querySelector(s)
  const plot = find('svg'),
    list = find('#graph-list'),
    status = find('#graph-count')
  const scope = find('select'),
    filter = find('input')
  const expanded = new Set()
  let data, request, timer, drag, x, y, zoom
  find('#graph-name').textContent = ''
  find('#graph-name').title = file
  find('.graph-head button').onclick = () => dialog.close()
  filter.value = ''
  scope.value = 'local'
  dialog.showModal()

  async function load() {
    request?.abort()
    request = new AbortController()
    const { signal } = request
    const params = new URLSearchParams({
      file,
      q: filter.value,
      scope: scope.value,
    })
    for (const path of expanded) params.append('expand', path)
    status.textContent = 'Finding connections…'
    try {
      const response = await fetch('/~/v2/graph?' + params, { signal })
      if (!response.ok) throw Error()
      const next = await response.json()
      if (signal.aborted) return
      data = next
      find('#graph-name').textContent = data.nodes[0].display
      const count = data.nodes.length - 1
      status.textContent =
        (count ? count + (count === 1 ? ' note' : ' notes') : 'No matches') +
        (data.hidden
          ? ' · ' + data.hidden + ' hidden — filter to narrow'
          : '') +
        (data.skipped ? ' · ' + data.skipped + ' unreadable' : '')
      list.replaceChildren()
      if (!count)
        list.textContent = filter.value
          ? 'Try another path.'
          : 'No connections here. Try Whole folder.'
      data.nodes.forEach(({ file, display, relation, expandable }, i) => {
        if (!i) return
        const row = document.createElement('div')
        const link = document.createElement('a')
        link.href = '/' + encodePath(file)
        link.textContent = display
        link.title = file
        const icon = document.createElement('span')
        icon.className = relation
        icon.textContent = icons[relation]
        icon.setAttribute('aria-label', relation)
        row.append(icon, link)
        if (expandable || expanded.has(file)) {
          const expand = document.createElement('button')
          const active = expanded.has(file)
          expand.textContent = active ? '−' : '+'
          expand.title = (active ? 'Collapse ' : 'Expand ') + display
          expand.setAttribute('aria-label', expand.title)
          expand.onclick = () => {
            if (active) expanded.delete(file)
            else expanded.add(file)
            load()
          }
          row.append(expand)
        }
        row.onmouseenter = () => highlight(i)
        row.onmouseleave = () => highlight(-1)
        row.addEventListener('focusin', row.onmouseenter)
        row.addEventListener('focusout', row.onmouseleave)
        list.append(row)
      })
      fit()
    } catch {
      if (!signal.aborted) {
        data = null
        plot.replaceChildren()
        list.replaceChildren()
        status.textContent = 'Could not load links. Refresh the reader.'
      }
    }
  }

  function highlight(i) {
    for (const edge of plot.querySelectorAll('line')) {
      const selected =
        Number(edge.dataset.from) === i || Number(edge.dataset.to) === i
      edge.classList.toggle('active', selected)
    }
    for (const [id, node] of plot.querySelectorAll('a').entries())
      node.classList.toggle('active', i === id)
    for (const [id, row] of Array.from(list.children).entries())
      row.classList.toggle('active', i === id + 1)
  }

  function draw() {
    if (!data) return
    const w = plot.clientWidth,
      h = plot.clientHeight
    const points = data.nodes.map(({ x: nx, y: ny, degree }, i) => ({
      x: w / 2 + x + nx * w * 0.37 * zoom,
      y: h / 2 + y + ny * h * 0.36 * zoom,
      r: i ? 5 + Math.min(7, Math.sqrt(degree)) : 13,
    }))
    plot.replaceChildren()
    // Keep a sparse backbone. Hovering a note reveals its other edges.
    for (const [index, [a, b]] of data.edges.entries()) {
      const p = points[a],
        q = points[b]
      const line = svg('line', {
        x1: p.x,
        y1: p.y,
        x2: q.x,
        y2: q.y,
        'data-from': a,
        'data-to': b,
      })
      if (index >= data.visible_edges) line.classList.add('secondary')
      plot.append(line)
    }
    const boxes = points.map((p) => [
      p.x - p.r,
      p.y - p.r,
      p.x + p.r,
      p.y + p.r,
    ])
    data.nodes.forEach(({ file, display, relation }, i) => {
      const { x, y, r } = points[i]
      const a = svg('a', {
        href: '/' + encodePath(file),
        class: relation,
        tabindex: -1,
      })
      const title = svg('title', {})
      title.textContent = file
      const text = svg('text', { x, y: y + r + 17 })
      const leaf = display.split('/').pop() || display
      const name =
        file === display ? leaf.replace(/\.(md|markdown|mdown)$/i, '') : leaf
      text.textContent = name.length > 22 ? name.slice(0, 20) + '…' : name
      a.append(title, svg('circle', { cx: x, cy: y, r }), text)
      plot.append(a)
      const half = text.getComputedTextLength() / 2 + 5
      const cx = x < 0 || x > w ? x : Math.max(half, Math.min(w - half, x))
      text.setAttribute('x', cx)
      const top = y + r + 3
      if (
        i &&
        boxes.some(
          ([l, t, r, b]) =>
            cx + half > l && cx - half < r && top + 18 > t && top < b,
        )
      )
        text.classList.add('crowded')
      else boxes.push([cx - half, top, cx + half, top + 18])
      if (!i)
        a.onclick = (e) => {
          e.preventDefault()
          dialog.close()
        }
      a.onmouseenter = () => highlight(i)
      a.onmouseleave = () => highlight(-1)
    })
  }
  function fit() {
    x = 0
    y = 0
    zoom = 1
    draw()
  }
  function scale(f) {
    zoom = Math.min(5, Math.max(0.5, zoom * f))
    draw()
  }
  const buttons = dialog.querySelectorAll('.graph-zoom button')
  buttons[0].onclick = () => scale(0.8)
  buttons[1].onclick = fit
  buttons[2].onclick = () => scale(1.25)
  plot.onwheel = (e) => {
    e.preventDefault()
    if (e.deltaY) scale(e.deltaY > 0 ? 1 / 1.1 : 1.1)
  }
  plot.onpointerdown = (e) => {
    if (e.target.closest('a')) return
    plot.setPointerCapture(e.pointerId)
    drag = [e.clientX - x, e.clientY - y]
  }
  plot.onpointermove = (e) => {
    if (!drag) return
    x = e.clientX - drag[0]
    y = e.clientY - drag[1]
    draw()
  }
  plot.onlostpointercapture = () => {
    drag = null
  }
  scope.onchange = () => {
    clearTimeout(timer)
    expanded.clear()
    load()
  }
  filter.oninput = () => {
    clearTimeout(timer)
    request?.abort()
    timer = setTimeout(load, 150)
  }
  const observer = new ResizeObserver(draw)
  observer.observe(plot)
  dialog.onclose = () => {
    request?.abort()
    clearTimeout(timer)
    observer.disconnect()
    data = null
    list.replaceChildren()
    plot.replaceChildren()
  }
  load()
}
