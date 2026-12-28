# jreb-md-browser

<!-- impeccable:product-schema 1 -->

## Platform

Web and terminal

## Users

People reading Markdown stored on their computer. Project documentation and personal notes have equal priority.

## Stack

The Rust executable `md-explorer` connects `reader-core` to two interfaces. `reader-web` serves the Paperback UI with Axum and embedded HTML, CSS and JavaScript. `reader-tui` uses Ratatui and Crossterm. The terminal-only build omits the HTTP service. Node.js supplies web build dependencies, the GitHub and npm launchers, browser tests and npm packaging.

## Product purpose

Start in any directory. Web mode prints a local URL and opens the default browser when available. Browse files on the left and read the selected document on the right. Follow links between files and render Markdown, images and Mermaid diagrams inline. In a terminal, support the same navigation, search and document structure with keyboard and mouse controls. Render local image previews and text-based diagrams, offer the diagram source and let readers copy text. Default to read-only sessions. Offer local editing with explicit saves, source and preview side by side, and conflict protection.

## Finding and following notes

Readers can find a file by path or search document text, follow wiki links, choose between ambiguous paths, inspect properties and callouts, jump to headings and discover backlinks. Keep the index in memory and leave source files untouched until the user saves.
