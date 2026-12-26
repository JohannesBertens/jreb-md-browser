export const targets = [
  'linux-x64-gnu',
  'darwin-arm64',
  'darwin-x64',
  'win32-x64',
]
export const binary =
  process.platform === 'win32' ? 'md-explorer.exe' : 'md-explorer'
export function target() {
  const libc =
    process.platform === 'linux'
      ? process.report.getReport().header.glibcVersionRuntime
        ? '-gnu'
        : '-musl'
      : ''
  return process.platform + '-' + process.arch + libc
}
