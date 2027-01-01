# Changelog

## Unreleased

### Added

- Reopening a library resumes the last note and heading you read, separately for each library, person and device. Back restores the earlier visit’s reading position. Direct links and search hits still open their targets.

### Fixed

- Saving a changed note now preserves CRLF line endings instead of converting them to LF.

## [0.2.0]

### Added

- Participants and higher can edit notes in a window over the page (`~edit/<file>`). The live preview appears beside the source at editor widths of 840 px or more. Narrower windows switch between source and preview.
- Save with Ctrl+S or Cmd+S. Esc asks before discarding changes. Navigating away keeps the draft in browser storage with **Resume** and **Discard** actions.
- A refused save explains the reason and keeps the draft open with **Copy draft**, **Reload disk** and **Keep editing**. Unchanged saves leave the file untouched.

### Known limitation

- Saving a changed note writes LF line endings even if the original used CRLF.

## [0.1.0]

### Added

- The Markdown library kind (`md-explorer.library`): a folder of Markdown notes on a machine, read through the
  vendored Markdown core (`vendor/md_wasm.wasm`). Read (a Viewer's) follows the catalog (`revision`, `fileCount`,
  `initial`, `partial`) and answers pages with outline and tree, searches with byte ranges, backlinks, the link graph,
  files and link destinations; `refresh` lists the folder anew and a `changed` event follows a moved revision. Edit (a
  Participant's) drafts, previews and saves a note; a save over a draft taken before a change on disk is refused.
- The library's view: a title row naming the note and the library's folder (Find, Contents, Backlinks, Graph, Source,
  and inside a session Open in Files); the index of notes as a tree with a search over names and text (a drawer on a
  phone); the article drawn from the core's tree with Elanor's Markdown components (properties before the text, headings
  by their ids, callouts, tables, code, formulas and Mermaid through the page's engines, task lists, footnotes), links by
  the destinations the core resolved (a wiki link naming several notes asks first), pictures by their signed addresses;
  the contents following the scroll; backlinks after the text; the link graph around a note (scope, filter, zoom and
  pan, a list beside the plot); the note's source. The article is in the UI typeface throughout (headings too); code
  keeps its own. The piece of the address names a page at a heading or a search hit
  (`~/<note>/h/<id>`, `~/<note>/hit/<revision>/<start>/<end>`), the graph (`~graph/<note>/<scope>/q/<words>`) or the
  source (`~raw/<note>`).
- The agents' tools over a library, behind code mode as `md_explorer__library__<verb>`: `files`, `search`,
  `backlinks`, `graph`, `outline` and `open`. Each opens its library with Read for the call, so an agent without it is
  refused with where to look. Their cards in the transcript: `open`, `backlinks` and `graph` are rows of their own with
  "Open in library", which shows the note in the library's view; the others word their run's line.
- A library mentioned with `@` expands to where it is and the notes it holds; a project's "+ New" offers a library
  first, and its make form offers the project's own folder first. A folder without notes makes nothing.
- The library's pictures are served through `/x/md-explorer/asset/<workspace>/<library>/<path>` with ranges, by an
  address the `asset` method signs for the reader for an hour (the page sets no cookie), or by a request's own token.
- The machine rule holds as Files applies it: Use reaches any folder, Read alone only a place's folders.
- Licensed under MIT (`LICENSE`).
