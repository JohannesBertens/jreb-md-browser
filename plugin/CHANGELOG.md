# Changelog

## [0.1.0]

### Added

- The Markdown library kind (`jreb.md-explorer.library`): a folder of Markdown notes on a machine, read through the
  vendored Markdown core (`vendor/md_wasm.wasm`). Read follows the catalog (`revision`, `fileCount`, `initial`,
  `partial`) and asks pages with outline and tree, searches with byte ranges, backlinks, the link graph, files and
  link destinations; `refresh` lists the folder anew and a `changed` event follows a moved revision. The library's
  pictures are served through `/x/jreb.md-explorer/asset/<workspace>/<library>/<path>` with ranges, by an address the
  `asset` method signs for the reader for an hour (the page sets no cookie), or by a request's own token.
- The library's view: a title row naming the note and the library's folder (Find, Contents, Backlinks, Graph, Source,
  and inside a session Open in Files); the index of notes as a tree with a search over names and text (a drawer on a
  phone); the article drawn from the core's tree with Elanor's Markdown components (properties before the text, headings
  by their ids, callouts, tables, code, formulas and Mermaid through the page's engines, task lists, footnotes), links by
  the destinations the core resolved (a wiki link naming several notes asks first), pictures by their signed addresses;
  the contents following the scroll; backlinks after the text; the link graph around a note (scope, filter, zoom and
  pan, a list beside the plot); the note's source. The piece of the address names a page at a heading or a search hit
  (`~/<note>/h/<id>`, `~/<note>/hit/<revision>/<start>/<end>`), the graph (`~graph/<note>/<scope>/q/<words>`) or the
  source (`~raw/<note>`).
- Edit (a Participant's) drafts, previews and saves a note; a save over a draft taken before a change on disk is refused.
- A make form picking the folder on one of the machines the person may use; a folder without notes makes nothing.
- The machine rule holds as Files applies it: Use reaches any folder, Read alone only a place's folders.
