class MdExplorer < Formula
  desc "Read local Markdown in a browser or terminal"
  homepage "https://github.com/JohannesBertens/jreb-md-browser"
  version "0.6.0"

  if OS.mac? && Hardware::CPU.arm?
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.6.0/md-explorer-v0.6.0-darwin-arm64.tar.gz"
    sha256 "ef2d15b0d099f70b515f1b2b45a3663ae81076283eefce5905c3d4adbafea852"
  elsif OS.mac?
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.6.0/md-explorer-v0.6.0-darwin-x64.tar.gz"
    sha256 "0ef49b3c275aaa330ab2eb64f932af8153d956d0d0a402ea8afbe310bbc6ec33"
  else
    url "https://github.com/JohannesBertens/jreb-md-browser/releases/download/v0.6.0/md-explorer-v0.6.0-linux-x64-gnu.tar.gz"
    sha256 "a21c6bc03109e79b004e88136923772a68fb49e7ec755f28807ee3afa64048bb"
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
