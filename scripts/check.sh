#!/bin/sh
# Run from any directory after scripts/setup.sh. Stop at the first failure.
set -eu
cd "$(dirname "$0")/.."
export VIRTUAL_ENV="$PWD/target/checks"
export PATH="$VIRTUAL_ENV/bin:$PATH"
if [ ! -x "$VIRTUAL_ENV/bin/mkdocs" ] || [ ! -x node_modules/.bin/playwright ] || [ ! -x plugin/node_modules/.bin/pi-roam ]; then
    echo "Run ./scripts/setup.sh first." >&2
    exit 1
fi
git diff --check
git diff --cached --check
actionlint
shellcheck scripts/*.sh packaging/*.sh install.sh
sh packaging/docs.sh
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --release --workspace

# Reuse dependencies, then leave the full executable in target/release.
cli=target/release/md-explorer
cargo build --locked --release -p md-explorer --no-default-features
python tests/terminal.py "$cli" --only
cargo build --locked --release -p md-explorer
MD_BINARY="$cli" npm test
python tests/graphics.py "$cli"
python tests/terminal.py "$cli" --browser
npm run stage
MD_TEST_PTY=1 npm run test:package

# The Pi Roam plugin (plugin/): its TypeScript, Biome and `pi-roam plugin check`, then its server, worker and hot-swap
# tests and its page tests, the last two in the Chromium the browser tests above already need.
(
    cd plugin
    npm run check
    npm test
    npm run test:page
)
