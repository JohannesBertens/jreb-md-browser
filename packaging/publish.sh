#!/usr/bin/env bash
# Publish only the archives already attached to this release.
set -euo pipefail
version=$(node -p 'require("./package.json").version')
[[ $1 == "v$version" ]] || exit 1
gh release download "$1" --pattern '*.tgz' --pattern SHA256SUMS --dir publish
cd publish
grep '\.tgz$' SHA256SUMS | sha256sum -c -
publish() {
  local file="$1-$version.tgz" remote
  test -s "$file"
  if remote=$(npm view "$1@$version" dist.integrity 2>/dev/null); then
    [[ "$remote" == "sha512-$(openssl dgst -sha512 -binary "$file" | openssl base64 -A)" ]] || exit 1
  else
    npm publish "./$file" --access public --provenance
  fi
}
for platform in linux-x64-gnu darwin-arm64 darwin-x64 win32-x64; do
  publish "jreb-md-browser-$platform"
done
publish jreb-md-browser
