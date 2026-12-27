class MdExplorer < Formula
  desc "Read local Markdown in a browser or terminal"
  homepage "https://github.com/JohannesBertens/jreb-md-browser"
  version "0.3.0"

  if OS.mac? && Hardware::CPU.arm?
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.3.0/md-explorer-v0.3.0-darwin-arm64.tar.gz"
    sha256 "90972d5efb31621a0ac2322de07e3e502d5f44d3ee910a81e169f2de0f3505dc"
  elsif OS.mac?
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.3.0/md-explorer-v0.3.0-darwin-x64.tar.gz"
    sha256 "cce61766f55b48bf5612d1ffe7583753f48eb80c9456816284d1ede1b4318109"
  else
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.3.0/md-explorer-v0.3.0-linux-x64-gnu.tar.gz"
    sha256 "0bb3c06b6c8fd01a6dc010c91ea8e7c60473e2f52edd5996abaf94afafbdae4f"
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
