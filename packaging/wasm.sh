#!/usr/bin/env bash
# Build the C ABI over reader-core for the plugin, tune it, vendor it and smoke-test it. Needs the
# wasm32-unknown-unknown target (`rustup target add wasm32-unknown-unknown`) and wasm-opt (binaryen:
# `cargo install wasm-opt --locked`, which needs cmake and a C++ compiler). Run from anywhere.
set -euo pipefail
cd "$(dirname "$0")/.."
built=target/wasm32-unknown-unknown/wasm/md_wasm.wasm
tuned=plugin/vendor/md_wasm.wasm
cargo build --target wasm32-unknown-unknown --profile wasm --locked -p md-wasm
mkdir -p plugin/vendor
# -all lets binaryen at rustc's bulk-memory instructions; without it the pass refuses the module.
wasm-opt -Oz -all "$built" -o "$tuned"
node packaging/wasm.mjs "$built" "$tuned"
node crates/md-wasm/tools/smoke.mjs "$tuned"
