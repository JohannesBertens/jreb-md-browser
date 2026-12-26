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

## Local access

By default the read-only server listens on 127.0.0.1. Use a folder you trust. Other local processes can read its Markdown and supported images while the server runs. Hidden paths, symbolic links and node_modules are skipped. Scripts and unsafe HTML are filtered. Remote images can contact external hosts.

For a trusted network, add `--lan` to bind to 0.0.0.0 and print IPv4 URLs. Anyone who can reach the port can read the served files without authentication.

## Development

Run `npm ci` and `npm start` in this repository. For browser tests, install Chromium with `npx playwright install chromium` and run `npm test`.

See [Next steps](docs/Next%20steps.md) for the proposed roadmap.
