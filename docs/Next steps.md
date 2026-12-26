# Next steps

The first version opens a local folder, reveals the current file, and renders ordinary Markdown links, pictures and diagrams. The reader now makes it easier to **find a note and follow its references** without changing anything on disk.

All five features below are implemented. The original implementation plan and acceptance tests are preserved here. Try the reader with the [project README](../README.md).

## Features

| Priority | Reader’s question | Feature |
| --- | --- | --- |
| 1 | Where did I put that note? | Find a file by name or path |
| 2 | Which page does this reference mean? | Wiki links and image embeds |
| 3 | Where is the section I need? | A heading outline and stable return position |
| 4 | Why does this note look different here? | Properties and callouts |
| 5 | Who refers to this decision? | Content search and backlinks |

[Obsidian’s reading view](https://obsidian.md/help/edit-and-read) and [file explorer](https://obsidian.md/help/plugins/file-explorer) are the model for keeping the source folder visible while reading. [Joplin’s Markdown viewer](https://joplinapp.org/help/apps/markdown/) also shows how much you can do with standard Markdown and fenced diagrams. Keep those formats working as each extension lands.

## 1. Find a file

Start with the [quick switcher](https://obsidian.md/help/plugins/quick-switcher). Someone who remembers “deployment” should be able to open the right page without expanding every folder.

- Add a **Find files** input above the index. Pressing `/` outside an input should open the index and focus the field. Keep the browser’s native Find shortcut available.
- Filter the existing file list in memory. Rank exact filename matches first, then prefixes, then matches elsewhere in the path. Show the parent directory when two files share a name.
- Use arrow keys and Enter to follow a result. Escape restores the previous tree, scroll position and keyboard focus. A miss should show the query and a clear action.

**Acceptance test.** Put `deploy.md` in both `api/` and `web/`. Search for “dep”, choose the second match with the keyboard and verify its parent expands. On a phone, the index should close after selection.

## 2. Resolve local references

[Obsidian’s internal links](https://obsidian.md/help/links) support note names, display labels and section targets. Its [embed syntax](https://obsidian.md/help/embeds) also covers pictures. Implement these as extensions to the Markdown parser.

```markdown
[[Deployment]]
[[guides/Deployment#Rollback|Undo a release]]
![[images/topology.png|480]]
```

Build a single resolver from the already permitted file list. Try the current directory, then a root-relative path, then a unique filename anywhere in the folder. Prefer exact spelling. For ambiguous references, present the candidate paths. For missing references, keep the label readable and show the unresolved target.

```mermaid
flowchart TD
    Link[Note reference] --> Match{Exact path?}
    Match -->|Yes| Page[Open document]
    Match -->|No| Candidates{Filename matches}
    Candidates -->|One| Page
    Candidates -->|Several| Choose[Choose a path]
    Candidates -->|None| Missing[Show missing target]
```

Parse text tokens only. Preserve examples inside code spans and fenced blocks. Map section names to the IDs emitted by the heading renderer. Resolve pictures through the existing image endpoint and apply numeric widths up to the reading column’s width.

**Acceptance test.** Cover spaces, Unicode accents, duplicate names, heading fragments, escaped delimiters and filenames containing a literal hash. Verify that hidden paths, symlinks and references outside the served root stay inaccessible. Leave recursive note embeds for a later release.

## 3. Navigate long documents

Borrow the navigation part of [Outline](https://obsidian.md/help/plugins/outline). Add an **On this page** disclosure in the path bar for documents with several headings. Build it from the sanitized article’s headings and reuse their IDs. Keep the full reading width when it is closed.

Use ordinary fragment links so sections can be bookmarked. Wait for diagrams and images above a target to settle before the final scroll adjustment. Preserve the open folders and scroll position when going Back.

**Acceptance test.** Link to the second of two identically named headings below a large diagram. Reload, go to another page, then go Back. The intended heading should remain in view at desktop and phone widths.

## 4. Present notes faithfully

Recognize YAML front matter only at the beginning of a document. Parse a bounded block with a safe schema and show it in a collapsed **Properties** disclosure. Leave malformed input visible. Keep ordinary horizontal rules intact.

Support [callouts](https://obsidian.md/help/callouts) by recognizing a marker at the start of a blockquote. Start with note, tip and warning. Use a written label, preserve nested Markdown and leave unrecognized quotes readable.

**Acceptance test.** Compare a README containing horizontal rules with a personal note containing properties, nested lists and a collapsible tip. Check keyboard operation, narrow screens and text contrast.

## 5. Find related material

[Search](https://obsidian.md/help/plugins/search) and [backlinks](https://obsidian.md/help/plugins/backlinks) need more than filenames. Build this index on demand so the first page still opens promptly.

1. Read allowed documents with bounded concurrency. Extract plain text and outbound links using the same parser and resolver as the reader.
2. Keep the index in memory. Key entries by path and file modification data, refresh changed entries and remove deleted files.
3. Return a short text excerpt for each search match. Below a document, list resolved incoming links with their surrounding sentence. Escape excerpts before display.

**Acceptance test.** Rename a linked note, refresh and check that stale results disappear. Measure startup time, memory and first search latency against small and large folders. Keep the index out of the user’s directory.

## Release checklist

- [x] Run browser tests against a project tree and a personal notes folder.
- [x] Test without internet access using local images, fonts and Mermaid.
- [x] Check the tree, results and outline using only the keyboard.
- [x] Confirm that browsing leaves the original files unchanged.
- [x] Test the packed CLI from an unrelated directory before publishing to npm.

## Local performance check

One run on Node.js 22 used generated Markdown files of about 1 KB each. Times start at module import and exclude installation and browser rendering. Memory is the Node process’s resident set before and after the first search.

| Files | Listening | Index listing and first page ready | First search | Repeat search | Memory |
| --- | --- | --- | --- | --- | --- |
| 20 | 78 ms | 124 ms | 15 ms | 3 ms | 75 to 86 MiB |
| 2,000 | 77 ms | 190 ms | 230 ms | 43 ms | 90 to 123 MiB |

These figures describe the test machine and synthetic files. Larger notes, syntax highlighting and slower storage can change the results.
