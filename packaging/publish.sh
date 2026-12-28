#!/usr/bin/env bash
# Publish only the archives already attached to this release: the platform packages, the launcher and the Pi Roam
# plugin, each when the registry lacks its version.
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
# The plugin last. Its version is its own (plugin/package.json), and a version the registry has is immutable: a tarball
# with other bytes under it means the plugin or the module in it changed without a bump. A release without the plugin's
# tarball (one from before the plugin) publishes nothing for it.
plugin=$(node -p 'require("../plugin/package.json").name')
plugin_version=$(node -p 'require("../plugin/package.json").version')
file="$plugin-$plugin_version.tgz"
if ! grep -q " $file\$" SHA256SUMS; then
  echo "no $file in $1: nothing to publish for the plugin"
elif remote=$(npm view "$plugin@$plugin_version" dist.integrity 2>/dev/null); then
  if [[ $remote != "sha512-$(openssl dgst -sha512 -binary "$file" | openssl base64 -A)" ]]; then
    echo "$plugin@$plugin_version is published with other bytes: bump the plugin's version (plugin/package.json, plugin/plugin.json, plugin/CHANGELOG.md)" >&2
    exit 1
  fi
else
  npm publish "./$file" --access public --provenance
fi
