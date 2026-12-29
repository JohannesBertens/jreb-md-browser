# Changelog

## [0.2.0]

### Added

- Editing in the view: **Edit** beside **Source** for a Participant opens the note's editor (`~edit/<file>`) as a window
  over the page, 80% of the viewport each way (the whole screen on a phone): the source on the left and its live preview
  on the right from 840 px of the window (one pane at a time below, switched by Source and Preview), **Save** (Ctrl+S, Cmd+S) through the kind's `save`, **Cancel** (Esc, asked before a changed draft is
  dropped), a refused save keeping the draft with **Copy draft**, **Reload disk** and **Keep editing**, a `changed`
  event said in a line with the draft kept. The draft is the page's (kept in the browser per person and device): moving
  away from the editor keeps it and the view offers **Resume** and **Discard** until it is saved or dropped; the window's
  ×, a press outside it and Esc close it as Cancel does, never dropping a draft silently. An
  unchanged save writes nothing (the server compares too); a CRLF paste goes as LF; a file's CRLF are kept on save.
- `save` refuses with the core's own reason for anything but a change on disk ("The note could not be saved: …").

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
