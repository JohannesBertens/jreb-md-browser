#!/bin/sh
# One-time local prerequisites for macOS and Linux.
set -eu
cd "$(dirname "$0")/.."
for tool in actionlint shellcheck rustup npm python3; do
    command -v "$tool" >/dev/null || { echo "Install $tool first. See AGENTS.md." >&2; exit 1; }
done
rustup component add clippy rustfmt
npm ci --omit=optional
(cd plugin && npm install --ignore-scripts)
npx --no-install playwright install chromium
python3 -m venv target/checks
target/checks/bin/python -m pip install pexpect==4.9.0 pyte==0.8.2 mkdocs==1.6.1
