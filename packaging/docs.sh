#!/bin/sh
set -eu
out=dist/manual
mkdir -p "$out/docs"
repo=https://github.com/JohannesBertens/jreb-md-browser/blob/main
# The manual uses the same Markdown as GitHub. Keep source-only links on GitHub.
for file in README.md CHANGELOG.md CONTRIBUTING.md docs/*.md; do
    dest=$file
    if [ "$file" = README.md ]; then dest=index.md; fi
    sed -e "s|](fixtures/README.md)|]($repo/fixtures/README.md)|g" \
        -e "s|](../fixtures/README.md)|]($repo/fixtures/README.md)|g" \
        -e "s|](../.github/workflows/native.yml)|]($repo/.github/workflows/native.yml)|g" \
        -e 's|README.md#|index.md#|g; s|](../README.md)|](../index.md)|g' \
        "$file" > "$out/$dest"
done
cp docs/reader.css install.sh install.ps1 "$out/"
mkdocs build --strict
