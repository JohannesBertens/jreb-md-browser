#!/usr/bin/env bash
set -euo pipefail
version=$(node -p 'require("./package.json").version')
repo=https://github.com/JohannesBertens/jreb-md-browser
asset() {
  local archive="md-explorer-v$version-$1.tar.gz"
  local sum
  sum=$(sha256sum "release/$archive")
  echo "    url \"$repo/releases/download/v$version/$archive\""
  echo "    sha256 \"${sum%% *}\""
}
cat <<EOF2
class MdExplorer < Formula
  desc "Read local Markdown in a browser or terminal"
  homepage "$repo"
  version "$version"

  if OS.mac? && Hardware::CPU.arm?
$(asset darwin-arm64)
  elsif OS.mac?
$(asset darwin-x64)
  else
$(asset linux-x64-gnu)
    depends_on arch: :x86_64
  end

  def install
    bin.install "md-explorer"
    doc.install "NOTICES.txt"
  end

  test do
    assert_equal "md-explorer #{version}", shell_output("#{bin}/md-explorer --version").strip
  end
end
EOF2
