# Changelog

## [0.1.0]

### Added

- The Markdown library kind (`jreb.md-explorer.library`): a folder of Markdown notes on a machine, read through the
  vendored Markdown core (`vendor/md_wasm.wasm`). Read (a Viewer's) follows the catalog (`revision`, `fileCount`,
  `initial`, `partial`) and answers pages with outline and tree, searches with byte ranges, backlinks, the link graph,
  files and link destinations; `refresh` lists the folder anew and a `changed` event follows a moved revision. Edit (a
  Participant's) drafts, previews and saves a note; a save over a draft taken before a change on disk is refused.
- The library's view: the folder's tree, the note as a page with its outline, wiki links, backlinks and a search whose
  hit is marked, the link graph around a note, the note's source; the index a drawer on a phone.
- The agents' tools over a library, behind code mode as `jreb__md_explorer__library__<verb>`: `files`, `search`,
  `backlinks`, `graph`, `outline` and `open`. Each opens its library with Read for the call, so an agent without it is
  refused with where to look. Their cards in the transcript: `open`, `backlinks` and `graph` are rows of their own with
  "Open in library", which shows the note in the library's view; the others word their run's line.
- A library mentioned with `@` expands to where it is and the notes it holds; a project's "+ New" offers a library
  first, and its make form offers the project's own folder first.
- The library's pictures are served through `/x/jreb.md-explorer/asset/<library>/<path>`, with ranges, for the person
  the request is signed in as.
- The machine rule holds as Files applies it: Use reaches any folder, Read alone only a place's folders.
