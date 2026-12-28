export function enable(dialog, index, path, payload, sanitize) {
  const edit = document.querySelector('main header #edit')
  const find = (selector) => dialog.querySelector(selector)
  const text = find('textarea')
  const preview = find('article')
  const status = find('small')
  const save = find('#save')
  const toggle = find('#preview')
  const copy = find('#copy-draft')
  const reload = find('#reload-disk')
  const original = payload.source.replaceAll('\r\n', '\n')
  const dirty = () => text.value !== original
  const warn = (event) => {
    event.preventDefault()
    event.returnValue = true
  }
  const refresh = () => {
    window.removeEventListener('beforeunload', warn)
    if (index.sync)
      history.replaceState(
        history.state,
        '',
        location.pathname + '?sync' + location.hash,
      )
    location.reload()
  }
  // Also catch saves from another tab or the paired terminal.
  setInterval(async () => {
    if (
      document.hidden ||
      dialog.open ||
      document.querySelector('#graph').open ||
      document.activeElement.matches('input,textarea')
    )
      return
    try {
      const response = await fetch('/~/v2/saves')
      if (
        response.ok &&
        (await response.json()) !== index.saves &&
        !dialog.open
      )
        refresh()
    } catch {
      /* The local server may have stopped. */
    }
  }, 2000)
  edit.hidden = false
  if (!payload.tag) {
    edit.disabled = true
    edit.title = 'Read only. Check size, permissions and line endings.'
    return
  }
  const request = (method, signal) =>
    fetch('/~/v2/edit/' + path, {
      method,
      signal,
      headers: { 'X-MD-Edit': index.edit, 'If-Match': payload.tag },
      body: text.value,
    })
  const pane = find('.draft-preview')
  const wide = matchMedia('(min-width: 840px)')
  let timer, pending
  function follow() {
    const range = text.scrollHeight - text.clientHeight
    if (!text.hidden && !pane.hidden)
      pane.scrollTop =
        range > 0
          ? (text.scrollTop / range) * (pane.scrollHeight - pane.clientHeight)
          : 0
  }
  text.onscroll = follow
  function update(delay) {
    clearTimeout(timer)
    pending?.abort()
    if (pane.hidden || !dialog.open) return
    timer = setTimeout(async () => {
      const { signal } = (pending = new AbortController())
      try {
        const response = await request('POST', signal)
        if (!response.ok) throw Error()
        const html = await response.json()
        if (!signal.aborted) preview.replaceChildren(sanitize(html))
      } catch {
        if (!signal.aborted)
          preview.textContent = 'Preview unavailable. Your draft is still here.'
      }
      if (!signal.aborted) follow()
    }, delay)
  }
  function layout(full) {
    text.hidden = full
    pane.hidden = !full && !wide.matches
    toggle.textContent = full
      ? wide.matches
        ? 'Split'
        : 'Source'
      : wide.matches
        ? 'Preview only'
        : 'Preview'
    toggle.setAttribute('aria-pressed', String(full))
    update(0)
  }
  wide.onchange = () => layout(false)
  toggle.onclick = () => {
    layout(!text.hidden)
    if (!text.hidden) text.focus()
  }
  edit.onclick = () => {
    find('strong').textContent = decodeURIComponent(path)
    text.value = original
    dialog.showModal()
    text.focus()
    text.setSelectionRange(0, 0)
    text.oninput()
    layout(false)
  }
  text.oninput = () => {
    update(180)
    if (dirty()) window.addEventListener('beforeunload', warn)
    else window.removeEventListener('beforeunload', warn)
    status.textContent = dirty() ? 'Unsaved changes' : 'Ctrl+S or ⌘S to save'
  }
  const cancel = () => {
    if (!save.disabled && (!dirty() || confirm('Discard unsaved changes?')))
      refresh()
  }
  dialog.oncancel = (e) => {
    e.preventDefault()
    cancel()
  }
  find('#cancel-edit').onclick = reload.onclick = cancel
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text.value)
      status.textContent = 'Draft copied'
    } catch {
      text.select()
      status.textContent = 'Press Ctrl+C or ⌘C to copy'
    }
  }
  dialog.onkeydown = (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      if (!event.isComposing) save.click()
    }
  }
  save.onclick = async () => {
    if (toggle.disabled) return
    save.disabled = toggle.disabled = text.readOnly = true
    status.textContent = 'Saving…'
    try {
      const response = await request('PUT')
      if (response.ok) return refresh()
      status.textContent =
        response.status === 412
          ? 'Changed on disk. Copy your draft before reloading.'
          : 'Save failed. Check permissions, line length and the 1 MiB limit.'
    } catch {
      status.textContent = 'Connection lost. Check the file before retrying.'
    }
    copy.hidden =
      reload.hidden =
      save.disabled =
      toggle.disabled =
      text.readOnly =
        false
    if (text.hidden) toggle.click()
  }
}
