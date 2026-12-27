#!/usr/bin/env bash
# Assemble the four tested native packages without recompiling them.
set -euo pipefail
version=$(node -p 'require("./package.json").version')
[[ $1 == "v$version" && $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
mkdir -p release
cd release
for target in linux-x64-gnu darwin-arm64 darwin-x64 win32-x64; do
  pkg="jreb-md-browser-$target-$version.tgz"
  cp ../packages/*/"$pkg" .
  dir=$(mktemp -d)
  tar -xzf "$pkg" -C "$dir"
  out="$PWD/md-explorer-v$version-$target"
  if [[ $target == win32-x64 ]]; then
    (cd "$dir/package" && zip -q "$out.zip" md-explorer.exe NOTICES.txt)
  else
    chmod 755 "$dir/package/md-explorer"
    tar -czf "$out.tar.gz" -C "$dir/package" md-explorer NOTICES.txt
  fi
done
cp "../packages/md-explorer-ubuntu-24.04/jreb-md-browser-$version.tgz" .
sha256sum -- *.tar.gz *.zip *.tgz > SHA256SUMS
sha256sum -c SHA256SUMS
