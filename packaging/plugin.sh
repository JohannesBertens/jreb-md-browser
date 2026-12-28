#!/usr/bin/env bash
# Vendor the wasm job's module of this run (the md-wasm artifact, downloaded into plugin/vendor/ in place of the
# committed one), check it and pack the plugin for the release: the wasm.json beside the module must describe it, the
# smoke test must pass against fixtures/, and plugin.json's version must equal package.json's. Run by the release job
# after packaging/release.sh, which made release/ and SHA256SUMS; the tarball goes to release/ and its line to
# SHA256SUMS. Nothing is published here (packaging/publish.sh does, in the npm job). Locally, packaging/wasm.sh builds
# and vendors the module instead; to try this script on it, run it after that.
set -euo pipefail
cd "$(dirname "$0")/.."
vendor=plugin/vendor
for file in md_wasm.wasm wasm.json NOTICES.txt; do
    test -s "$vendor/$file" || { echo "$vendor/$file is missing: download the wasm job's md-wasm artifact into $vendor first" >&2; exit 1; }
done
node packaging/wasm.mjs --check "$vendor/md_wasm.wasm"
node crates/md-wasm/tools/smoke.mjs "$vendor/md_wasm.wasm"
name=$(node -p 'require("./plugin/package.json").name')
version=$(node -p 'require("./plugin/package.json").version')
[[ $version == "$(node -p 'require("./plugin/plugin.json").version')" ]] || {
    echo "plugin/package.json says $version and plugin/plugin.json another version" >&2
    exit 1
}
mkdir -p release
npm pack ./plugin --pack-destination release >/dev/null
cd release
sha256sum "$name-$version.tgz" >> SHA256SUMS
sha256sum -c SHA256SUMS
