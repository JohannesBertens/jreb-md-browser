# Editing and optional Vim navigation

**Design proposal only.** The current reader is read-only. Raw Markdown preview does not change files or enable editing.

## Which experience should come first?

There is no reliable market-share breakdown for Markdown editing modes across terminal and browser readers. The [Stack Overflow developer survey](https://survey.stackoverflow.co/2025/) measures editor use, not Markdown workflows. The following order reflects fit for this project.

| Approach | Familiar example | Fit for md-explorer |
| --- | --- | --- |
| Source and preview | [VS Code Markdown preview](https://code.visualstudio.com/docs/languages/markdown) | Start here. Use the existing Rust renderer and preserve the original source, including YAML, wiki links, callouts and Mermaid. |
| External editor | [Git editor selection](https://git-scm.com/docs/git-var) | The fastest path for terminal users with an existing Vim, Neovim, Helix or graphical editor setup. |
| Live preview inside the editor | [Obsidian Live Preview](https://obsidian.md/blog/live-preview-update/) | Consider later. Hiding markup around a moving cursor requires selection, undo, IME and accessibility testing. |
| Rich text | [ProseMirror](https://prosemirror.net/) | Defer until every supported Markdown extension can round-trip without losing source formatting. |

## Phase 1 — Local editing and explicit saves

- Keep reading as the default. Require an explicit local editing session. Reject editing with LAN mode. Allow existing, indexed Markdown files only. Exclude images, new files, renames and deletion.
- **Terminal.** Press `e` to suspend the TUI and open the current note in a configured editor. Prefer a project-specific command, then `VISUAL`, then `EDITOR`. Pass the filename as one argument without shell interpolation. Document wait flags for GUI editors. Restore terminal input, mouse and graphics on every exit path. Reload the saved file on return and find the nearest previous section. The external editor owns its own undo, writes and conflict handling.
- **Browser.** Add a separate Edit control alongside Raw. Start with a native labeled text area, Save, Cancel and a rendered preview using the existing sanitizer. Support Ctrl+S or Cmd+S while editing. Keep the draft in memory, confirm before discarding it and leave failed saves editable. Preserve line endings, Unicode, front matter and the final newline. Open large files read-only above a tested editor limit.
- **Rust.** Expose a narrow save operation in reader-core. Revalidate workspace membership and reject symlinks, traversal, redirected parents and replaced files. Check the original file version before writing. Use a same-directory temporary file, preserve permissions and replace atomically where supported. Serialize in-process saves per note. Reject unsupported cases explicitly. An unrelated external process can still race the final replace.
- **HTTP.** Require a loopback-only session, validated Host and Origin, an unguessable edit capability sent in a custom header and bounded UTF-8 request bodies. Keep the capability out of URLs and logs. Apply [OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html). Use a per-file content ETag and require [If-Match](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/If-Match). Return 412 on a stale save and offer compare, copy draft or reload. Never silently overwrite changes.

## Phase 2 — Coordinate both readers

Pause incoming navigation for a dirty editor. Show a pending destination and let the user save, discard or stay. Share saved revisions through the existing event stream, with a separate document change event for same-file saves. Reindex the affected file and refresh links, outline, search results and other clean views. Keep unsaved keystrokes, undo stacks and selections local. If an external editor changes the file while a browser draft is open, keep the draft and flag the conflict.

For an embedded terminal editor, evaluate [tui-textarea](https://docs.rs/tui-textarea/latest/tui_textarea/) against the current Ratatui version. For syntax highlighting, multi-selection and richer undo in the browser, evaluate lazy-loaded [CodeMirror 6](https://codemirror.net/docs/ref/). Add these only if the basic editing experience proves insufficient.

## Optional Vim navigation

Start with an opt-in reader keymap shared by both interfaces. Keep default shortcuts intact. Use a terminal flag or environment setting and a browser preference, with help showing active bindings. Map keys to existing navigation actions. Avoid adding an editor engine for reading.

| Keys | Proposed reading action |
| --- | --- |
| `j`, `k` | Scroll a row or move through a focused list |
| `h`, `l` | Pan wide content or collapse and expand a folder |
| `gg`, `G` | First and last position |
| Ctrl+D, Ctrl+U | Half-page movement in the terminal |
| `/`, `n`, `N` | Search the current note and move between matches once in-page search exists |

Follow [Vim motions](https://vimhelp.org/motion.txt.html) and [scroll commands](https://vimhelp.org/scroll.txt.html). Clear a pending `g` on timeout, focus change, Escape or an unrelated key. Keep browser-reserved shortcuts and Ctrl+P pairing intact. Let prompts, text inputs, selections, composing text and editors handle their own keys. Scope browser bindings to the focused reader and support disabling them under [WCAG character key shortcut guidance](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html). Phase 1 would let users choose Vim itself for editing.

## Acceptance checks

Test byte-preserving no-op saves, CRLF and LF files, combining characters, emoji, duplicate headings, raw HTML, diagrams, very large notes, permissions, failed writes, interrupted editors, stale tabs, external changes and concurrent saves. Test that reading sessions, LAN access, cross-origin requests, unsupported paths and missing capabilities cannot write. Exercise both directions of navigation after saving, and verify that no remote navigation discards a draft.
