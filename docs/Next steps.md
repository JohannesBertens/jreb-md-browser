# Next steps

The five reading features below are available in both native modes of **md-explorer**. The [architecture guide](Architecture.md) explains how the Rust workspace shares them. Start with the [README](../README.md) for a tour.

## What comes next

Version 0.7 adds [local editing](Editing.md) with a live preview and explicit saves. The next release ships [Markdown libraries](https://github.com/JohannesBertens/jreb-md-browser/tree/main/plugin), the Pi Roam plugin built on the same core (the plugin `md-explorer`, version 0.1): a folder of notes on a machine the Pi reaches, read in Pi Roam with its tree, outline, wiki links, backlinks, link graph and search, and agents' tools over it. Plugin 0.2 is planned as: `env.watch`, so a change on disk moves the revision by itself instead of the 30-second listing; a graph laid out on the page; an allowlisted proxy for remote pictures, capped at 5 MiB per image, which the page's CSP keeps out today; editing in the view, over the contract's existing `edit` methods; and "Open as Markdown library" on the coding rail's project rows, once the rail's API allows it. In the standalone readers, drawing math instead of showing the TeX remains to be decided. Optional Vim navigation remains a proposal.

These are proposed follow-up checks and improvements. The five sections below describe the shipped behavior they build on.

1. **Check the same journey in both readers.** Open a project README and a personal note. Follow a wiki link to the second of two identically named headings. Compare the resolved path, heading ID and return position. Add any disagreement to the shared fixture and test it in both Playwright and a pseudo-terminal.
2. **Make large folders easier to measure.** Run the native benchmark with 20 and 2,000 files, then change one file and repeat a search. Record cold and warm timings separately. Check that renaming a target also updates links in otherwise unchanged files.
3. **Exercise terminal compatibility.** Try a narrow Herdr pane and a wide local terminal. Check pictures in color and monochrome, inspect diagram source with `m`, drag over a link and copy it. Verify the pasted text in a separate application with clipboard access enabled.
4. **Verify distribution.** Install each staged platform package with its matching launcher. After publishing the platform packages, test the launcher from a clean directory before promoting it. Check both browser startup and `tui`. Install the plugin on a Pi from its folder, from npm or with **Add plugin**, and open a library of `fixtures/` and one of 2,000 notes.

## Features

| Priority | Reader’s question | Feature |
| --- | --- | --- |
| 1 | Where did I put that note? | Find a file by name or path |
| 2 | Which page does this reference mean? | Wiki links and image embeds |
| 3 | Where is the section I need? | A heading outline and stable return position |
| 4 | Why does this note look different here? | Properties and callouts |
| 5 | Who refers to this decision? | Content search and backlinks |

[Obsidian’s reading view](https://obsidian.md/help/edit-and-read) and [file explorer](https://obsidian.md/help/plugins/file-explorer) are the model for keeping the source folder visible while reading. [Joplin’s Markdown viewer](https://joplinapp.org/help/apps/markdown/) also shows how much you can do with standard Markdown and fenced diagrams. The shared parser keeps ordinary Markdown available alongside these extensions.

## 1. Find a file

The [quick switcher](https://obsidian.md/help/plugins/quick-switcher) inspired a shortcut for opening a note without expanding every folder. Press `/` in either reader or click **Find** in the terminal. The Rust catalog ranks filenames and paths. Parent directories distinguish identical names. Use arrows and Enter to open a match or Escape to return.

**Acceptance test.** Put `deploy.md` in both `api/` and `web/`. Search for “dep”, choose the second match with the keyboard and verify its parent expands. On a phone, the index should close after selection.

## 2. Resolve local references

[Obsidian’s internal links](https://obsidian.md/help/links) support note names, display labels and section targets. Its [embed syntax](https://obsidian.md/help/embeds) also covers pictures. The shared parser recognizes both forms.

```markdown
[[Deployment]]
[[guides/Deployment#Rollback|Undo a release]]
![[images/topology.png|480]]
```

The resolver checks the current directory, a root-relative path and then a unique filename anywhere in the folder. Exact spelling takes priority. Each reader offers choices for ambiguous names and leaves missing references readable.

```mermaid
flowchart TD
    Link[Note reference] --> Match{Exact path?}
    Match -->|Yes| Page[Open document]
    Match -->|No| Candidates{Filename matches}
    Candidates -->|One| Page
    Candidates -->|Several| Choose[Choose a path]
    Candidates -->|None| Missing[Show missing target]
```

Code spans and fences preserve the example syntax. The core assigns IDs to sections and resolves local images. The browser sizes pictures in the reading column. The terminal scales local previews to fit the available cells.

**Acceptance test.** Cover spaces, Unicode accents, duplicate names, heading fragments, escaped delimiters and filenames containing a literal hash. Verify that hidden paths, symlinks and references outside the served root stay inaccessible. Leave recursive note embeds for a later release.

## 3. Navigate long documents

Inspired by [Outline](https://obsidian.md/help/plugins/outline), **On this page** lists document headings. The browser uses bookmarkable fragments. In the terminal press `o`, select a heading and use Backspace to return. In the full build, Ctrl+P opens the current section in the browser.

**Acceptance test.** Link to the second of two identically named headings below a large diagram. Reload, go to another page, then go Back. The intended heading should remain in view at desktop and phone widths.

## 4. Present notes faithfully

A bounded YAML mapping at the start of a note becomes **Properties**. Ordinary horizontal rules remain visible. Note, tip and warning [callouts](https://obsidian.md/help/callouts) keep their labels and nested Markdown. Click a disclosure in either reader or select it with `]` and press Enter in the terminal.

**Acceptance test.** Compare a README containing horizontal rules with a personal note containing properties, nested lists and a collapsible tip. Check keyboard operation, narrow screens and text contrast.

## 5. Find related material

[Search](https://obsidian.md/help/plugins/search) and [backlinks](https://obsidian.md/help/plugins/backlinks) use the same in-memory index. The core extracts plain text, links and source ranges from parsed documents on demand. The browser offers **Contents** and **Backlinks**. The terminal uses Ctrl+F and `b`. Both readers can jump from an excerpt to the matching passage.

**Acceptance test.** Rename a linked note, refresh and check that stale results disappear. Measure startup time, memory and first search latency against small and large folders. Keep the index out of the user’s directory.

## Release checklist

- [x] Run browser tests against a project tree and a personal notes folder.
- [x] Test without internet access using local images, fonts and Mermaid.
- [x] Check the tree, results and outline using only the keyboard.
- [x] Confirm that browsing leaves the original files unchanged.
- [x] Test the packed CLI from an unrelated directory before publishing to npm.

## Native performance

The [native benchmark](Architecture.md#testing-and-distribution) measures the Rust HTTP service, including its shared Markdown index. Browser painting and terminal layout are separate costs.
