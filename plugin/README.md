# Markdown libraries

Read and edit an existing folder of Markdown notes in Pi Roam. Follow wiki links, search across files, inspect backlinks and explore the link graph. The [md-explorer](https://github.com/JohannesBertens/jreb-md-browser) core runs as WebAssembly on your Pi. Nothing extra needs to run on the machine holding the notes.

## Install

Use Pi Roam 1.12.x or a compatible later 1.x release and Node.js 26.15.1 or newer. Choose **Add plugin** on the Plugins page or run:

```sh
pi-roam plugin install npm:jreb-md-explorer
```

Pi Roam calls the plugin `md-explorer`. Use **`jreb-md-explorer`** on npm: the unprefixed name belongs to a different package. To try a checkout instead, run `pi-roam plugin install ./plugin` from the repository root.

## Open a folder

As an Editor, choose **+ New → Markdown library**. A project offers its own folder first. You can also pick another folder on a machine you can use. The folder must contain at least one `.md`, `.markdown` or `.mdown` file. On your first visit, a root `README.md` opens first if present.

**Reading position.** Reopen a library to return to the last note and heading you read. Each library remembers your place separately in this browser on this device. Back returns to the passage you left on that visit. A link to a specific page, heading or search hit still opens its target.

- **Read (Viewer or higher).** Use **Find** for files and text, **Contents** for headings, **Graph** for connections and **Source** for raw Markdown. Machine access still applies: with Read alone, the folder must be within the place’s folders.
- **Edit (Participant or higher).** Choose **Edit** beside **Source**. Wide windows show source and live preview together. On a phone, switch between them. **Save** (Ctrl+S or Cmd+S) writes to the original file. **Cancel** (Esc) asks before discarding changes. Navigate away to keep a draft and choose **Resume** to return. If a save conflicts, **Copy draft** before **Reload disk**.
- **Ask an agent.** Mention the library with `@` and ask, “Find the rollback instructions and open that heading.” Choose **Open in library** on the card. The six tools (`files`, `search`, `backlinks`, `graph`, `outline`, `open`) are read-only. An agent with separate file access can still change notes.

See the [library reference](docs/libraries.md) for roles, tool arguments, addresses, images, index limits and editing limits. See the [plugin changelog](CHANGELOG.md) for version history.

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
repository's [docs/Architecture.md](../docs/Architecture.md) says how the server feeds it.

## License

MIT, like the md-explorer repository it lives in: its [`LICENSE`](../LICENSE) is copied into this folder as
`LICENSE`, which ships with the package.
