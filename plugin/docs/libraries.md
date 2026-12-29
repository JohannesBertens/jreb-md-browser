# Markdown libraries

A Markdown library is a folder of Markdown notes on a machine the Pi reaches, read through the Markdown core of
the md-explorer reader, compiled to WebAssembly and running on the Pi's server. This page is for the people who use one and the
agents who work in a Pi that has them: what a library is, who may read and edit it, the tools an agent has, how the
view's address is spelled, how pictures reach the page, how editing works, and what 0.2 leaves out.

## What a library is

A library is a thing of the kind `md-explorer.library` ("Markdown library"): a folder on a machine, and what the
core holds of it. An Editor of a place makes one with **+ New**, whose form picks a folder on one of the machines the
person may use there; at a project, the project's own folder is offered first. The folder must exist and hold at least
one Markdown note; one without is refused with "This folder holds no Markdown notes." and nothing is made. A library
made without a machine goes on This device. A library is a content kind: it shows in the rail and as a tab, with no
home tile or app of its own. The plugin needs three of Pi's own plugins, which every Pi has: `pi.environments` (the
machines), `pi.files` (the machine rule) and `pi.sign-in` (the pictures' addresses).

The core catalogs the Markdown files below the folder: hidden paths, symbolic links and `node_modules` are skipped (the
server's walk never enters a hidden or `node_modules` folder either), a root `README.md` is the first note shown, and
each picture is cataloged as an attachment with its MIME type from the core's own table. The library's state says where
it is and what it holds: `folder`, `machine`, `revision` (the catalog's, moved by every change the core sees),
`fileCount`, `initial` (the first note, when there is one) and `partial`.

Limits keep a library's memory bounded: a note over 32 MiB, unreadable or not UTF-8 is cataloged but not searched
(it appears in `skipped`); the core holds at most 64 MiB of text per library, newest notes first, and past it the
catalog is `partial: true` and a page beyond the budget loads one note at a time when it is asked for (`need_text`, then
the note's text, then the page again). A listing is taken as current for 30 seconds: a call past that lists the folder
anew and reloads what changed (a note whose size or modification time moved is read again), `refresh` lists anew at
once, and a `changed` event follows a load that moved the revision. A library's reader lingers ten minutes past its last
use, then goes; the compiled module stays for the server's life.

Should the core fail on a note (a panic in the WebAssembly is a trap that takes the reader with it), the reader is
rebuilt and the call is refused with "The reader failed on this library. It starts anew; try again."; the next call loads
the library again. Nothing on disk is touched by reading.

## The ticks

**Read** is a Viewer's. It gives the library's state and everything a reader asks: `files` (the notes whose path
matches), `search` (hits across the notes with their byte spans, or with `backlinks` the notes linking to one),
`graph` (the link graph around a note in a scope), `page` (one note parsed: source, outline, tree and footnote spans),
`resolve` (where a link leads), `asset` (a picture's signed address and type, for the page), `refresh`, and the
`changed` event.

**Edit** is a Participant's and gives Read. It adds `draft` (a note's text as it is on disk, with the tag a save hands
back), `preview` (the page a draft would make) and `save` (writes the draft unless the note changed since the tag was
given). A save lists the folder anew first, so a change on disk is one the core sees, and refuses with "The note changed
on disk since it was opened. Copy your draft, reload the file and apply your change anew."; any other reason the core
gives (a carriage return in the text, the limits below, a control character) is refused with that reason ("The note could
not be saved: Use LF in drafts."). A save of the file's own text writes nothing. An accepted save is written atomically
(a temporary file beside the note, flushed, renamed over it) and the folder is listed anew after it, so the view's `changed`
event brings the saved page. No tool edits: see the tools below.

## The machine rule

Who reaches a library's folder is decided by the machine rule, as Files applies it, at every call and not only at the
make:

- A person with **Use** on the machine reaches any folder on it, anywhere.
- A person with **Read** alone (a Viewer or a Participant without Use) reaches only the place's folders: the library's
  folder must be one of them (symbolic links followed, then checked).
- An agent with Work on the machine reaches any folder on it, as everywhere; without Work, nothing.

The `making` checks the same for the maker (the server itself may name any machine). A refusal carries the words of the
rule's own plugins: "This machine isn't available here." or "You may not use this machine here." from Environments
("Agents may not work on this machine here." for an agent), and "Only people who may use this machine can open files
outside this place's folders." from Files for a folder outside them. The refusals a library adds are its own: a note
the library lacks ("There is no note … in this library."), a path that is not a picture of the library, a machine that
can't be reached now, a folder that can't be read.

## The tools

An agent working in a session gets six tools over the kind, in code mode as `md_explorer__library__<verb>`. Each
takes `library` (its id, from `pi__things__workspace__things`, a make's answer or an `@` mention) and opens the library
with Read for the call: an agent that may not read it is refused with where to look. Every answer is what the server
answers a reader, in the core's spelling (snake_case where it mirrors the core), and every `start`, `end` and `offset`
is a **byte offset into the note's UTF-8**, not a character or a UTF-16 code unit.

| Tool | Takes | Answers |
| --- | --- | --- |
| `files` | `q?` | `{ results: [{ file }], truncated }`: the notes whose path contains `q`, every note without it. |
| `search` | `q` | `{ results: [{ file, excerpt, start, end, revision }], truncated, skipped, partial, missing, revision }`: the hits, best first, each with its line and byte span; `partial` or a filled `missing` says the index is not whole. |
| `backlinks` | `file` | As `search`: the notes linking to `file`, each with the line its link is in. |
| `graph` | `file?`, `scope?`, `q?`, `expand?` | `{ nodes: [{ file, display, degree, expandable, relation, x, y }], edges: [[from, to]], visible_edges, hidden, skipped }`: the graph around `file` (the first note by default) in a scope (`both`, `in`, `out` or `folder`), filtered by `q`, with the neighbours of `expand` drawn however far they sit. |
| `outline` | `file` | `{ file, revision, outline: [{ id, text, level, offset }] }`: the headings top to bottom; `id` is the anchor a link names (`file#id`). |
| `open` | `file`, `heading?`, `hit?` | `{ library, spot }`: where the view shows the page, at a heading (by its id from `outline`) or with a hit marked. It asks the page first, so a heading the note lacks is refused. It shows nothing to the agent. |

No tool edits, by decision: agents edit notes as files themselves through the machine's files (the `pi.files` tools),
and the library's refresh picks the change up. The kind's `instructions` remind the model that spans are bytes and that
`open` is for the person. The view's graph asks `file`, `scope` and `q` only; `expand` is a tool's means.

**Cards.** In the transcript, `open`, `backlinks` and `graph` are rows of their own: the library's card with the note's
path and **Open in library**, which opens the view at the page (at the heading `open` named). `search` stays in its
run's line ("Searched `setup`"), as `files` ("Listed the notes") and `outline` ("Read the outline of `notes/Guide.md`")
do; their answers are the model's to use. A card draws from the call's arguments only, once the call is done. A reader
not let in on the library sees "Not available" and no Open.

**Mentions.** A library mentioned with `@` in an input expands, within the mention's budget, to where it is and the
notes it holds: "A Markdown library at `/path/to/folder`. Its notes: README.md, notes/Guide.md, …".

**Recommended.** A project's **+ New** offers a library first among what it makes, and the make form offers the
project's own folder first, so a library of a project's notes is two presses.

## The view's address

The kind has one view, `md-explorer.library`, which owns a piece of the library's address. The piece is spelled
the same way by the view and by a tool's **Open in library** (`library-spot.ts`), so what `open` answers is what the
address holds:

| Piece | Shows |
| --- | --- |
| (nothing) or `~` | The library at its first note (a `README.md` first). |
| `~/<file>` | The note, as its path below the folder (`~/notes/Guide.md`). |
| `~/<file>/h/<id>` | The note scrolled to the heading `id` (the `outline`'s). |
| `~/<file>/hit/<revision>/<start>/<end>` | The note with the bytes of a search hit marked and scrolled to, when the revision is still the catalog's; found at another revision, the hit may be elsewhere now and is not marked. |
| `~graph/<file>/<scope>` or `~graph/<file>/<scope>/q/<words>` | The link graph around the note in a scope (`both`, `in`, `out`, `folder`: the tabs **Links**, **Linked from**, **Links to**, **In this folder**), filtered to the notes whose path contains the words; zoom and pan are the view's own, not the address's. |
| `~raw/<file>` | The note's source as it is on disk. |
| `~edit/<file>` | The note's editor (below). |

A note's path is the core's own: names below the library's folder joined by `/`, each escaped as a full path's segments
are (`%` as `%25`, `\` as `%5C`). The piece is a trust boundary (anything may be typed into an address): a piece that
names no note, scope, id or number is unreadable, and the view shows its start. Heading and graph are history steps
(Back leaves them); the graph's filter changes in place.

Pictures of a note (below) and links between notes need no piece of their own: a link to a note is a link to that
note's piece, and a wiki link naming several notes opens them to pick from.

## Pictures

A picture of the library reaches the page through the asset route,
`/x/md-explorer/asset/<workspace>/<library>/<path>?pi-roam-token=…`. The page sets no cookie (a reader is signed in
by a token the link carries), so an `<img>` cannot bring one: the view asks the kind's `asset` for the picture's path
instead, which checks what the caller reaches (the machine rule) and what the core cataloged, and answers the route's
address **signed for the reader's sign-in for an hour**, with the core's MIME type; a caller without a sign-in is refused
with "Sign in to see the library's pictures.". The route itself holds the library as the person the request is signed in
as (by that token, or by one a request of its own carries), applies the same admission and lookup (403 without Read, 404
for a file beside the notes that is no attachment), reaches the machine as the server reaches it, and opens the file
without following its last component. The answer carries `Content-Security-Policy: default-src 'none'` and serves
ranges, inline. Until the address is in, a picture shows its description; a refusal shows the description and the reason,
never a broken image. A picture elsewhere, or missing, shows its description and says why: the page's CSP keeps remote
pictures out (see below).

## Editing

A person with Edit sees **Edit** beside **Source** in the view's title row; the editor opens at `~edit/<file>` as a window
over the page, 80% of the viewport each way (the whole screen on a phone, where 80% would be no gain over the page), with
the page kept behind it. From 840 pixels of the window's width the note's source is on the left (the code typeface) and
its live preview on the right, drawn
by the core's `preview` a fifth of a second after the last keystroke and following the source's place (the caret's line,
or the first visible one); **Preview only** hides the source and **Split** shows both. Below that width (and on a phone)
one pane shows at a time, switched by **Source** and **Preview**. The source keeps the focus while the preview updates.
Links in a preview are text, and diagrams are drawn but inert: following a link is reading's.

**Save** (the button, Ctrl+S or Cmd+S) sends the draft through `save` with the tag `draft` gave; the view then returns
to reading the saved page. A save of the file's own text asks nothing and leaves the editor. A refused save keeps the
draft open with its words and three ways out: **Copy draft** (the clipboard; the line then says so), **Reload disk**
(asked first; the file's text as it is now replaces the draft), and **Keep editing**. **Cancel** (the button or Esc)
asks before a changed draft is dropped, and leaves at once otherwise.

The draft is the page's: it is kept for the library while you move around (a link, Back, the index, a card's **Open in
library** all leave the editor, and a line under the title row offers **Resume** and **Discard**), kept in the browser
for the person and the device across reloads, and written to the note only by Save. There is **no autosave and no crash
recovery** of the note itself: what is not saved is not on disk, and the browser's storage may be cleared; keep backups.
While a draft is open, a `changed` event (another writer, another session) is said in a line ("The library changed; your
draft is kept.") and does not replace what the editor shows; a later Save is refused as a conflict. A paste with CRLF
line endings is taken as LF; a file with CRLF keeps them on save (the line says so). Browser close warnings are not
relied on.

Only existing, indexed UTF-8 Markdown notes up to 1 MiB, 60,000 lines and 32,000 bytes a line are editable; a draft the
core refuses (a read-only file, mixed line endings, a symlink, a note past a limit) is said in the editor's place with a
way back.

## What 0.2 leaves out

- **Remote pictures.** The page's CSP blocks them; a note shows the picture's description with a note saying so. 0.2
  plans an allowlisted proxy route, capped per picture.
- **The coding rail's action.** "Open as Markdown library" on a project's row waits for the rail's API to allow it;
  a project's **+ New** offering a library first carries the intent.
- **Agent writes.** No tool edits a note (by decision); agents edit the files themselves.
- **Watching the folder.** A listing is taken as current for 30 seconds and listed anew on `refresh`; 0.2 plans
  `env.watch` so a change on disk moves the revision by itself.
- **Page-side graph layout.** The positions (`x`, `y`) come from the core's deterministic layout; the page zooms and
  pans. 0.2 may lay out on the page.
- **Math.** The core parses `$…$` and `$$…$$` into math nodes and the view draws them through the page's formula
  engine (KaTeX); the standalone terminal and browser readers of md-explorer show the TeX as written.
