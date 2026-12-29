# Local editing

This guide covers the standalone terminal and browser. The Pi Roam plugin [Markdown libraries](https://github.com/JohannesBertens/jreb-md-browser/blob/main/plugin/docs/libraries.md) uses your role instead of `--edit` and keeps drafts in browser storage.

Editing is opt-in from v0.7.0. [Install md-explorer](../README.md#getting-started), then run one of these commands in a trusted folder.

```sh
md-explorer tui --edit
md-explorer web --edit
```

Press **Ctrl+P** in the terminal for a paired browser. The browser shares the same editing permission. Without `--edit`, both readers stay read-only. **Raw** and the reader’s **F2** preview always stay read-only.

## Terminal

Press **e** while reading. Edit the source with the arrow keys, Home, End, Enter and Backspace. Use **Ctrl+Z** and **Ctrl+Y** for undo and redo. At 96 columns or wider, the editor shows the source on the left and a live preview on the right. The preview follows the cursor line and updates after a short typing pause. Narrower terminals show source by default. **F2** switches to a full-width rendered text preview. Scroll with the arrows or Page Up and Page Down, then press **F2** again to continue writing.

**Ctrl+S** saves and returns to reading. **Esc** cancels. If the draft changed, press **y** to discard or another key to continue. **Ctrl+G** sends the draft to the terminal clipboard using OSC 52 where supported. Verify the clipboard before discarding a conflicting edit.

## Browser

Choose **Edit** beside **Raw**. At 840 pixels or wider, the source appears on the left and the live preview follows its scroll position on the right. Choose **Preview only** for a full-width preview and **Split** to return. Smaller windows switch between **Preview** and **Source**. Save with **Ctrl+S**, **Cmd+S** or **Save**. **Cancel** or **Esc** asks before discarding changes. Preview uses the Rust renderer and the reader’s HTML sanitizer. Interactive links and diagram enhancements are reserved for reading.

An open editor pauses incoming navigation. After saving or canceling, the paired reader follows the latest destination. Visible browser readers check for saves every two seconds while reading. The terminal checks when it returns to reading. Only saved changes reach the other reader. Reload for edits made outside this session.

If another writer changes the file, the save fails and keeps your draft open. Use **Copy draft**, check the clipboard, then **Reload disk** and reconcile your edits. There is no autosave or crash recovery. Keep backups. Browser close warnings can be unreliable on mobile.

## File and security limits

- Only existing, indexed UTF-8 Markdown notes up to 1 MiB, 60,000 lines and 32,000 bytes per line are editable. Mixed line endings, unsupported control characters, symlinks and read-only files are excluded. On Unix, hard links and special permission bits also prevent editing.
- Saves keep LF or CRLF and the final newline as edited. Unchanged saves leave the file untouched. A same-directory temporary file replaces the original after a second version check. File permissions are copied. Ownership, extended attributes and ACLs may change. In-process writes are serialized. Another program can still race the final replacement.
- Editing requires loopback. The server checks Host, Origin, a session header and the original file version. Other local processes with access to the server can obtain the session header. Keep the port private. Never expose it through a proxy or tunnel.
- Browser preview follows the reader’s image policy. Remote images may contact their hosts.

## Design references

The workflow follows [VS Code’s source and preview approach](https://code.visualstudio.com/docs/languages/markdown), [conditional HTTP writes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/If-Match), [OWASP guidance on custom request headers](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) and [MDN’s guidance on unsaved changes](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event).

## Optional Vim navigation proposal

Start with an opt-in reader keymap shared by both interfaces. Keep default shortcuts intact. Use a terminal flag or environment setting and a browser preference, with help showing active bindings. Map keys to existing navigation actions. Avoid adding an editor engine for reading.

| Keys | Proposed reading action |
| --- | --- |
| `j`, `k` | Scroll a row or move through a focused list |
| `h`, `l` | Pan wide content or collapse and expand a folder |
| `gg`, `G` | First and last position |
| Ctrl+D, Ctrl+U | Half-page movement in the terminal |
| `/`, `n`, `N` | Search the current note and move between matches once in-page search exists |

Follow [Vim motions](https://vimhelp.org/motion.txt.html) and [scroll commands](https://vimhelp.org/scroll.txt.html). Clear a pending `g` on timeout, focus change, Escape or an unrelated key. Keep browser-reserved shortcuts and Ctrl+P pairing intact. Let prompts, text inputs, selections, composing text and editors handle their own keys. Scope browser bindings to the focused reader and support disabling them under [WCAG character key shortcut guidance](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html).
