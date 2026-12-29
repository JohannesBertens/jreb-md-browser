# Contributing to md-explorer

People and coding agents use the same review process. Start with a concrete example of what you want to improve. For a bug, include the smallest Markdown file that reproduces it, the command, expected and actual output, and `md-explorer --version`. Include the terminal or browser version and OS for display issues. Replace private notes, paths and tokens with sample data.

For plugin issues, include the Pi Roam and plugin versions, your role and whether the notes are on This device or a remote machine.

For editing changes, read [Local editing](docs/Editing.md). Test with temporary notes. Cover version conflicts, unchanged file contents, canceled drafts and both split and narrow layouts. Run the paired browser tests to check that navigation preserves drafts.

## Set up a checkout

Fork the repository for a pull request. Clone your fork, create a branch and follow the [build instructions](README.md#build-from-source). For example, from a clean checkout with stable Rust, Node.js 22+ and npm installed, run the following.

```sh
git switch -c fix/reader-navigation
npm ci --omit=optional
cargo build --release --locked -p md-explorer
(cd fixtures && ../target/release/md-explorer tui)
```

Open the field guide, follow a link, press **Ctrl+P** and check the same page in the browser. Use **q** to quit. Run the reader in a disposable folder when testing untrusted input. Keep the server on loopback.

## Choose where to make the change

| Area | Start here | Check |
| --- | --- | --- |
| Parsing, link resolution, search and file access | `crates/reader-core` | Rust workspace tests and shared fixtures |
| Terminal input, layout and graphics | `crates/reader-tui` | Both terminal builds and pseudo-terminal tests |
| HTTP responses and browser UI | `crates/reader-web` and `web/` | Chromium tests at desktop and mobile widths |
| Commands and pairing | `crates/md-explorer` | CLI help and two-way navigation and scrolling |
| The wasm module and the Pi Roam plugin | `crates/md-wasm` and `plugin/` | `cargo test -p md-wasm`, then `npm run check`, `npm test` and `npm run test:page` in `plugin/` |
| Packaging | `packaging/`, `install.sh` and `install.ps1` | Offline launcher and an isolated install directory |

Read the [architecture guide](docs/Architecture.md) before changing behavior shared by both readers. Keep shared logic in Rust. Keep JavaScript focused on browser interactions and the launcher. Preserve the terminal-only build, bounded image handling and local file restrictions.

## Test your change

The full suite needs Node.js 26.15.1 or later for the plugin. Node.js 22 still suffices for the standalone build above. Add a regression test that fails before the fix. Follow the [development setup](README.md#development) and run `./scripts/check.sh` before committing and pushing. The same result covers both steps when the tested tree is unchanged. The suite includes paired browser and terminal tests, and the Pi Roam plugin's checks and tests (the plugin follows [Pi Roam's rules for plugins](https://github.com/JohannesBertens/jreb-md-browser/blob/main/plugin/README.md#develop); its texts live in `plugin/messages.ts`, its API is `plugin/contract.ts`). For an installer change, set `MD_EXPLORER_INSTALL_DIR` to an empty temporary directory and verify the installed version. Check that a bad checksum leaves the previous binary intact.

To build the documentation, run `./scripts/setup.sh` once and then `PATH="$PWD/target/checks/bin:$PATH" sh packaging/docs.sh` from the repository root. Serve the result with `python3 -m http.server 8000 --bind 127.0.0.1 --directory dist/site`. Edit the source Markdown. The generated site stays under `dist/`.

## Working with coding agents

- Read repository instructions and inspect `git status` before editing. Preserve changes you did not make.
- Agree on scope and acceptance criteria with the maintainer. Keep the diff focused and explain any new dependency.
- Use synthetic fixtures. Never include personal documents, environment secrets or credentials in logs or commits.
- Report the commands you ran, outcomes and any checks you skipped. Ask for explicit authorization before pushing, tagging or publishing on a maintainer’s behalf.

## Submit a pull request

Run `git diff --check` and inspect the staged diff. Include the problem, the change and how you tested it. Add a screenshot or short terminal transcript for visible changes. Update the user guide when commands or shortcuts change. Leave version bumps, release tags and generated Homebrew formula updates to the [release process](docs/Releasing.md).
