# Markdown libraries

A library lets you read and edit a folder of Markdown notes on a machine your Pi can reach. The files stay on that machine. The Pi Roam server runs the Markdown core as WebAssembly.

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

**Edit** is available to Participants and higher and includes Read. `draft` returns the text and a version tag, `preview` renders a draft without writing it, and `save` checks the tag and validates the text before replacing the note. See [Editing](#editing) for limits and conflict recovery. No library tool requests Edit.

## The machine rule

Who reaches a library's folder is decided by the machine rule, as Files applies it, at every call and not only at the
make:

- A person with **Use** on the machine reaches any folder on it, anywhere.
- A person with **Read** alone (a Viewer or a Participant without Use) reaches only the place's folders: the library's
  folder must be within them (symbolic links followed, then checked).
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

## Resuming a note

Open a library without specifying a note to continue at the last heading you were reading. The heading follows the same position as **Contents**. Before the first heading, or if the heading no longer exists, you start at the top of the note. On a first visit or if the note is gone, the library opens its initial note.

Back returns to the earlier visit’s position, even after you’ve read another note. Scrolling doesn’t add history entries. A direct link, a search result or **Open in library** on a tool card takes you to the specified target instead of your last reading position.

The plugin remembers the note path and heading ID in browser storage, separately for each library, person and device. It doesn’t write bookmarks into your files or sync them between devices. Clearing browser storage can reset your place. Drafts are kept separately.

## The view's address

The kind has one view, `md-explorer.library`, which owns a piece of the library's address. The piece is spelled
the same way by the view and by a tool's **Open in library** (`library-spot.ts`), so what `open` answers is what the
address holds:

| Piece | Shows |
| --- | --- |
| (nothing) or `~` | The last note and heading read here, otherwise the initial note (a root `README.md` first). |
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

Choose **Edit** beside **Source** to open an editor over the page. The window uses 80% of the viewport in each direction and fills the screen on a phone. The **editor width**, not the browser width, determines the layout:

- At 840 px or wider, type on the left and follow the preview on the right. **Preview only** hides the source; **Split** restores it.
- Below 840 px, switch between **Source** and **Preview**.

The preview updates about 200 ms after you stop typing and follows your position in the source. Links and diagrams aren’t interactive in the preview.

**Save** (Ctrl+S or Cmd+S) writes the note and returns to reading. Saving unchanged text leaves the file untouched. If you choose **Cancel** (Esc), close the window or click outside it, the editor asks before discarding changes.

**Returning to a draft.** If you navigate away instead, choose **Resume** or **Discard** when you return. Drafts are stored in the browser for your account and device, separately for each library and note. They can survive a reload, but clearing browser storage can erase them. There is no autosave to the note.

**Conflicts.** A library change doesn’t replace an open draft. Before saving, the server refreshes the folder and checks the note’s version tag. If it detects a conflict, the draft stays open. Choose **Keep editing**, or use **Copy draft**, verify your clipboard, then **Reload disk** and reapply your changes. Reloading replaces the draft after confirmation.

**File limits.** Edit existing UTF-8 Markdown notes only: at most 1 MiB, 60,000 lines and 32,000 bytes per line. Mixed line endings and unsupported control characters are refused. Symbolic links are skipped. The machine must allow creating a temporary file in the library root and renaming it over the note. The plugin does not copy the original file’s permissions or lock out other writers.

**Line endings.** Drafts use LF. On save, the server restores CRLF if the original note used it. This fix is unreleased: the npm package at 0.2.0 writes LF when you change a CRLF note.

## Reading limits and differences

- **Images.** The page blocks remote images and shows their descriptions instead. Local pictures use the signed URLs described above.
- **External changes.** The plugin doesn’t watch the folder. The next request after the 30-second cache interval checks for changes. The `refresh` method forces a new listing.
- **Graph.** The server computes positions. The page supports scope, filtering, zoom and pan. Only the `graph` tool exposes `expand`.
- **Math.** Pi Roam renders `$…$` and `$$…$$` with KaTeX. The standalone readers show the TeX source.
