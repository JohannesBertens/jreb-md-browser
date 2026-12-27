import { spawn } from 'node:child_process'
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
export function launch(path) {
  const child = spawn(path, process.argv.slice(2), { stdio: 'inherit' })
  const handlers = new Map()
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    const forward = () => child.kill(signal)
    process.on(signal, forward)
    handlers.set(signal, forward)
  }
  child.on('error', (error) => {
    console.error(error.message)
    process.exitCode = 1
  })
  child.once('close', (code, signal) => {
    for (const [name, handler] of handlers) process.off(name, handler)
    if (signal && process.platform !== 'win32')
      process.kill(process.pid, signal)
    else process.exitCode = code === 0 ? 0 : code > 0 ? code : 1
  })
}
