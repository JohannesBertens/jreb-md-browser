#!/bin/sh
set -eu
out=dist/manual
mkdir -p "$out/docs" "$out/plugin"
repo=https://github.com/JohannesBertens/jreb-md-browser/blob/main
site=https://github.com/JohannesBertens/jreb-md-browser/tree/main/plugin
# The manual uses the same Markdown as GitHub. Keep source-only links on GitHub, and point a link to the plugin's
# pages at the site's own copies of them: the plugin's README is plugin/index.md and its docs/libraries.md is
# plugin/libraries.md, so a page under docs/ reaches them through ../.
for file in README.md CHANGELOG.md CONTRIBUTING.md docs/*.md; do
    dest=$file
    base=
    if [ "$file" = README.md ]; then dest=index.md; fi
    case $file in docs/*) base=../ ;; esac
    sed -e "s|](fixtures/README.md)|]($repo/fixtures/README.md)|g" \
        -e "s|](../fixtures/README.md)|]($repo/fixtures/README.md)|g" \
        -e "s|](../.github/workflows/native.yml)|]($repo/.github/workflows/native.yml)|g" \
        -e "s|]($site)|](${base}plugin/index.md)|g" \
        -e "s|]($repo/plugin/README.md|](${base}plugin/index.md|g" \
        -e "s|]($repo/plugin/docs/libraries.md)|](${base}plugin/libraries.md)|g" \
        -e 's|README.md#|index.md#|g; s|](../README.md)|](../index.md)|g' \
        "$file" > "$out/$dest"
done
# The plugin's pages, under plugin/: a link to its docs/libraries.md is to the page beside it; a link to the
# repository's README, changelog or architecture is to the site's own page for it, and one to its LICENSE stays on
# GitHub (the manual carries no license file).
for file in plugin/README.md plugin/CHANGELOG.md plugin/docs/libraries.md; do
    case $file in
        plugin/README.md) dest=plugin/index.md ;;
        plugin/docs/libraries.md) dest=plugin/libraries.md ;;
        *) dest=$file ;;
    esac
    sed -e "s|](docs/libraries.md)|](libraries.md)|g" \
        -e "s|](../LICENSE)|]($repo/LICENSE)|g" \
        -e 's|](../README.md)|](../index.md)|g' \
        "$file" > "$out/$dest"
done
cp docs/reader.css install.sh install.ps1 "$out/"
mkdocs build --strict
