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
  const request = (method) =>
    fetch('/~/v2/edit/' + path, {
      method,
      headers: { 'X-MD-Edit': index.edit, 'If-Match': payload.tag },
      body: text.value,
    })
  edit.onclick = () => {
    find('strong').textContent = decodeURIComponent(path)
    text.value = original
    dialog.showModal()
    text.focus()
    text.setSelectionRange(0, 0)
    text.oninput()
  }
  text.oninput = () => {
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
  toggle.onclick = async () => {
    if (!preview.hidden) {
      preview.hidden = true
      text.hidden = false
      toggle.textContent = 'Preview'
      toggle.setAttribute('aria-pressed', 'false')
      text.focus()
      return
    }
    toggle.disabled = true
    text.readOnly = true
    try {
      const response = await request('POST')
      if (!response.ok) throw Error()
      preview.replaceChildren(sanitize(await response.json()))
      text.hidden = true
      preview.hidden = false
      toggle.textContent = 'Source'
      toggle.setAttribute('aria-pressed', 'true')
    } catch {
      status.textContent = 'Preview unavailable. Your draft is still here.'
    } finally {
      toggle.disabled = text.readOnly = false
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
