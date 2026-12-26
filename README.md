# jreb-md-browser

Browse a folder of Markdown files in your web browser. Open a project README, follow links into its documentation, or read a directory of personal notes.

## Getting started

With Node.js 22 or newer, run this from the folder you want to read.

```sh
npx --yes github:JohannesBertens/jreb-md-browser
```

The server prints a local URL and opens your default browser. Add `--no-open` to skip launching a browser. Press **Ctrl+C** in the terminal to stop the server.

After publication to the npm registry, the short command will be `npx jreb-md-browser`. For now, use the GitHub command above.

## Reading files

The reader opens the root README first, falling back to the first Markdown file. Select a file in the index or follow a [link to another document](PRODUCT.md#product-purpose). Use your browser’s Back and Forward buttons to retrace your steps. Refresh to see changes on disk.

| Content | Support |
| --- | --- |
| Documents | .md, .markdown and .mdown |
| GitHub Flavored Markdown | Tables, task lists, strikethrough and fenced code |
| Images | Relative paths, root paths and web URLs |
| Diagrams | Fenced Mermaid blocks |

### Example diagram

```mermaid
flowchart LR
  Folder --> Index
  Index --> Document
  Document --> Image
  Document --> Diagram
```

## Finding a page

Press `/` to focus the file finder. Type a filename or part of its path. Use the arrow keys to select a result, Enter to open it and Escape to return. **Contents** searches the text of the documents and shows up to 200 matches with excerpts. Use your browser’s Find shortcut within the current page.

**On this page** lists the headings of longer documents. Select a heading to get a bookmarkable URL. Expand **Backlinks** at the bottom of a page to see where other files link to it. The first content search or backlink request builds an in-memory index. Further requests check for changes. No index files are written.

## Reading notes

Wiki links can name a document, a heading or an image. For example, a folder containing a deployment guide might use the following references.

```markdown
[[Deployment]]
[[guides/Deployment#Rollback|Undo a release]]
![[images/topology.png|480]]
```

The reader tries the current folder and then the root. A unique filename also works across folders. If a name is ambiguous, choose a path. Escape a literal hash in a filename with `\#`. Recursive note embeds are outside the current scope.

A YAML mapping between `---` lines at the start of a file opens as **Properties**. The reader accepts up to 16,384 characters using a restricted YAML schema. Note, tip and warning callouts support nested Markdown. Append `-` for a collapsed callout or `+` for an expanded one.

> [!TIP]- Keyboard navigation
> Press **Tab** to focus a folder, the page outline or a callout, then **Enter** to toggle it.

## Local access

By default the read-only server listens on 127.0.0.1. Use a folder you trust. Other local processes can read its Markdown and supported images while the server runs. Hidden paths, symbolic links and node_modules are skipped. Scripts and unsafe HTML are filtered. Remote images can contact external hosts.

For a trusted network, add `--lan` to bind to 0.0.0.0 and print IPv4 URLs. Anyone who can reach the port can read the served files without authentication.

## Development

Run `npm ci` and `npm start` in this repository. For browser tests, install Chromium with `npx playwright install chromium` and run `npm test`.

See [Next steps](docs/Next%20steps.md) for the implementation checklist and examples.
