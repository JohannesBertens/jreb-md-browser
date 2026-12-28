# Changelog

## [0.1.0]

### Added

- The agents' tools over a library, behind code mode as `jreb__md_explorer__library__<verb>`: `files`, `search`,
  `backlinks`, `graph`, `outline` (what the server answers a reader: byte spans, the catalog revision) and `open`
  (where to show a page for the person). Each opens its library with Read for the call, so an agent without it is
  refused with where to look. A library mentioned with `@` expands to where it is and the notes it holds.
- The tools' cards in the transcript: `open`, `backlinks` and `graph` are rows of their own with "Open in library",
  which shows the note in the library's view (at the heading `open` named); the others word their run's line. A reader
  not let in on the library sees "Not available".
- A library is among what a project's "+ New" offers first, and its make form offers the project's own folder first.

- The Markdown library kind (`jreb.md-explorer.library`): a folder of Markdown notes on a machine, read through the
  vendored Markdown core (`vendor/md_wasm.wasm`). Read follows the catalog (`revision`, `fileCount`, `initial`,
  `partial`) and asks pages with outline and tree, searches with byte ranges, backlinks, the link graph, files and
  link destinations; `refresh` lists the folder anew and a `changed` event follows a moved revision. The library's
  pictures are served through `/x/jreb.md-explorer/asset/<library>/<path>` with ranges, for the person the request is
  signed in as.
- Edit (a Participant's) drafts, previews and saves a note; a save over a draft taken before a change on disk is refused.
- A make form picking the folder on one of the machines the person may use; a folder without notes makes nothing.
- The machine rule holds as Files applies it: Use reaches any folder, Read alone only a place's folders.
