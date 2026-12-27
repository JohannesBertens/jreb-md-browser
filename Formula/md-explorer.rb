class MdExplorer < Formula
  desc "Read local Markdown in a browser or terminal"
  homepage "https://github.com/JohannesBertens/jreb-md-browser"
  version "0.5.0"

  if OS.mac? && Hardware::CPU.arm?
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.5.0/md-explorer-v0.5.0-darwin-arm64.tar.gz"
    sha256 "4c74f3ed9278382d57d952fe9f12f0e531077ff6a927d1dbb88dd4c4df46a3b7"
  elsif OS.mac?
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.5.0/md-explorer-v0.5.0-darwin-x64.tar.gz"
    sha256 "b873fc43e18d9de1f36bf90a6cc39aeb2fc0080dd166fc004b1dee886a47c7e4"
  else
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.5.0/md-explorer-v0.5.0-linux-x64-gnu.tar.gz"
    sha256 "23e0a33532ed79b539861a8a370622e116f2e22d6027d71e7593e4b84802c61f"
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
