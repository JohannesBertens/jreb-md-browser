# Working on md-explorer

## Before every commit and push

1. Record user-visible changes in [CHANGELOG.md](CHANGELOG.md), newest first. Inspect `git status -sb` and the diff. Preserve other work. Add a regression test for behavior changes.
2. On macOS or Linux, install stable Rust via rustup, Node.js 22+ with npm, Python 3 with venv and pip, actionlint and ShellCheck. On macOS, `brew install actionlint shellcheck` supplies both linters. Run `./scripts/setup.sh` from the repository root on a fresh checkout, after dependency changes or after cleaning `target/`. On Linux, install Chromium system libraries if Playwright requests them.
3. Stage only the intended changes, inspect `git diff --cached` and run **`./scripts/check.sh` before committing**. It checks the working tree, so keep it consistent with what you staged. Fix failures and rerun until it exits successfully.
4. **Before pushing**, confirm the exact revision has passed the same suite. Reuse the pre-commit result only if the committed tree matches the tested files and nothing changed. After a rebase, merge, amendment or edit, rerun `./scripts/check.sh`. Report blockers or skipped checks before proceeding. Never claim an untested change passed.
5. Push only when authorized. Check the resulting GitHub Actions run. Version tags publish a release and update Homebrew. Get explicit release approval before tagging.

The suite checks diffs, workflows, shell scripts, documentation, formatting, Clippy, Rust tests, both binaries, Chromium, terminal images and input, paired navigation and scrolling, the offline launcher, and the Pi Roam plugin in `plugin/` (its TypeScript, Biome and `pi-roam plugin check`, its server, worker, hot-swap and page tests). It uses headless Chromium and temporary notes. Windows contributors should run the Unix suite in WSL with its own checkout and dependencies. For platform-specific work also verify the native Windows build.

## Project boundaries

- Read CONTRIBUTING.md and docs/Architecture.md for the component map. Keep Markdown interpretation and file restrictions in reader-core. Keep JavaScript focused on browser interaction and launching the packaged executable. The Pi Roam plugin in `plugin/` follows Pi Roam's plugin rules (texts people read in `plugin/messages.ts`, its API in `plugin/contract.ts`); start from its README.
- Keep the terminal-only build working without Node.js. Do not fetch remote images in the terminal or emit untrusted control sequences.
- Use synthetic fixtures. Do not commit generated output, credentials or private notes, except `plugin/vendor/`, the compiled Markdown core the plugin ships (`packaging/wasm.sh` rebuilds it; a release replaces it with CI's build). Keep reading read-only by default. Restrict writes to explicit local `--edit` sessions and use the shared save path in reader-core. Test conflicts and draft preservation in both readers.
- Routine GitHub checks cover Linux. Use the manual native workflow for cross-platform previews. See docs/Releasing.md for releases.
