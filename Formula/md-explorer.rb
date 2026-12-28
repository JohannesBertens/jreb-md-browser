class MdExplorer < Formula
  desc "Read local Markdown in a browser or terminal"
  homepage "https://github.com/JohannesBertens/jreb-md-browser"
  version "0.7.0"

  if OS.mac? && Hardware::CPU.arm?
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.7.0/md-explorer-v0.7.0-darwin-arm64.tar.gz"
    sha256 "67a7ad02cd43965a1867bdce6b5c0b5fdca6c2e5bb11dbd451bf267d3eeeed51"
  elsif OS.mac?
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.7.0/md-explorer-v0.7.0-darwin-x64.tar.gz"
    sha256 "3db4a1212256b6b5890351140a53695ff426b99bd4985a3c0eb84c4b6ff882b4"
  else
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.7.0/md-explorer-v0.7.0-linux-x64-gnu.tar.gz"
    sha256 "c1386d22c825b1f9abb11e4d2362a14855314b65324c5439c1e46e859c07ac85"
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
