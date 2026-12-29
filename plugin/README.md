# Markdown libraries

A **Markdown library** is a folder of notes on one of your machines, read in Pi Roam: the folder's tree, each note as a
page with its outline, wiki links, backlinks, the link graph around a note and search over the text. The Markdown core
of the [md-explorer](https://github.com/JohannesBertens/jreb-md-browser) reader runs as WebAssembly on the Pi's server, so the
machine holding the notes installs nothing. Make a library with **+ New** at a place (a project's own folder is offered
first) or with the make form's folder picker; the folder must hold at least one note. **Read** (a Viewer's) shows the
library and lets agents search it; **Edit** (a Participant's) also opens the editor (**Edit** beside **Source**, a window
over the page, 80% of the viewport, the whole screen on a phone): the note's source on the left and its live preview on
the right, **Save** (Ctrl+S, Cmd+S) and **Cancel** (Esc), a refused
save keeping the draft with **Copy draft**, **Reload disk** and keep editing; a draft is kept while you move around and
offered back until it is saved or discarded. Your agents get `files`, `search`, `backlinks`, `graph`, `outline` and
`open` as `md_explorer__library__<verb>`, with cards in the transcript: **Open in library** on `open`, `backlinks` and
`graph` shows the note beside the conversation. There is no agent write tool: agents edit notes as files themselves
through the machine's files, and the library's refresh picks the change up. A library mentioned with `@` expands to where
it is and the notes it holds. The view's address names a page (`~/notes/Guide.md`, at a heading `…/h/<id>` or at a
search hit `…/hit/<revision>/<start>/<end>`), a note's graph (`~graph/<file>/<scope>/q/<words>`), its source
(`~raw/<file>`) and its editor (`~edit/<file>`). [docs/libraries.md](docs/libraries.md) has the rest: the ticks, the
machine rule, each tool's answer, the address pieces, pictures, editing, and what 0.2 leaves out.

Install it from its folder (`pi-roam plugin install <folder>`), from npm (`pi-roam plugin install npm:jreb-md-explorer`)
or with **Add plugin** on the Plugins page. Pi Roam knows the plugin as `md-explorer`; its npm package is
`jreb-md-explorer`, because `md-explorer` is taken there by another package. It needs Pi Roam 1.12 or later on the Pi
and nothing on the machine that holds the notes.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the page's component tests in a real browser, from a copy of the plugin without its
`node_modules` (a server refuses to build a plugin that has the API under its own `node_modules`): it needs Chrome or
Chromium (`CHROMIUM_BIN` names one it doesn't find by itself), as does the hot-swap test under `npm test`. The same
copy is what the server and worker tests build (`test/subject.ts`).

The plugin ships the Markdown core as `vendor/md_wasm.wasm`, built from `crates/md-wasm` of the repository by
`packaging/wasm.sh` (locally) or by the `wasm` job of the repository's workflow (for a release); `vendor/wasm.json`
records the core's version, the ABI's and the module's SHA-256, and `vendor/NOTICES.txt` the crates in it. The
repository's `docs/Architecture.md` says how the server feeds it.

## License

MIT, like the md-explorer repository it lives in ([`LICENSE`](https://github.com/JohannesBertens/jreb-md-browser/blob/main/LICENSE);
this folder's `LICENSE` is a copy of it, and ships with the package).
