#!/bin/sh
# Install the latest GitHub release or a specific tag, e.g. sh install.sh v0.6.0
set -eu

install_reader() (
    case "$(uname -s)-$(uname -m)" in
        Darwin-arm64) platform=darwin-arm64 ;;
        Darwin-x86_64) platform=darwin-x64 ;;
        Linux-x86_64)
            if ldd --version 2>&1 | grep -qi musl; then
                echo "Linux binaries require glibc. Build from source for musl." >&2
                exit 1
            fi
            platform=linux-x64-gnu ;;
        *) echo "Unsupported platform. See the source build instructions." >&2; exit 1 ;;
    esac
    base=https://github.com/JohannesBertens/jreb-md-browser/releases
    tag=${1:-latest}
    if [ "$tag" = latest ]; then
        base=$base/latest/download
    else
        printf '%s\n' "$tag" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+$' ||
            { echo "Expected a release tag such as v0.6.0" >&2; exit 1; }
        base=$base/download/$tag
    fi
    bin=${MD_EXPLORER_INSTALL_DIR:-"$HOME/.local/bin"}
    case "$bin" in /*) ;; *) echo "Use an absolute installation directory." >&2; exit 1 ;; esac
    work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    cd "$work"
    curl -fsSLo SHA256SUMS "$base/SHA256SUMS"
    archive=$(awk -v end="-$platform.tar.gz" 'index($2, end) {print $2}' SHA256SUMS)
    printf '%s\n' "$archive" | grep -Eq '^md-explorer-v[0-9]+\.[0-9]+\.[0-9]+-' ||
        { echo "Release has no matching archive." >&2; exit 1; }
    curl -fsSLo reader.tar.gz "$base/$archive"
    awk -v file="$archive" '$2 == file {print $1 "  reader.tar.gz"}' SHA256SUMS > selected.sha256
    if command -v sha256sum >/dev/null; then
        sha256sum -c selected.sha256
    else
        shasum -a 256 -c selected.sha256
    fi
    tar -xzf reader.tar.gz md-explorer
    mkdir -p "$bin"
    install -m 755 md-explorer "$bin/md-explorer"
    "$bin/md-explorer" --version
    echo "Installed in $bin"
    case ":$PATH:" in
        *":$bin:"*) ;;
        *) echo "Add $bin to your PATH to run md-explorer." ;;
    esac
)

install_reader "$@"
