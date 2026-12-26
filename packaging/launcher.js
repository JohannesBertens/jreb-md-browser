#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { binary, target, targets } from './platform.js'

const require = createRequire(import.meta.url)
const platform = target()
const pkg = 'jreb-md-browser-' + platform
function launch() {
  if (!targets.includes(platform))
    throw Error('Unsupported platform ' + platform)
  const version = require('./package.json').version
  if (require(pkg + '/package.json').version !== version)
    throw Error('Expected ' + pkg + '@' + version)
  const child = spawn(
    require.resolve(pkg + '/' + binary),
    process.argv.slice(2),
    {
      stdio: 'inherit',
    },
  )
  const handlers = new Map()
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    const forward = () => child.kill(signal)
    process.on(signal, forward)
    handlers.set(signal, forward)
  }
  child.on('error', fail)
  child.once('close', (code, signal) => {
    for (const [name, handler] of handlers) process.off(name, handler)
    if (signal && process.platform !== 'win32')
      process.kill(process.pid, signal)
    else process.exitCode = code === 0 ? 0 : code > 0 ? code : 1
  })
}
function fail(error) {
  console.error('md-explorer:', error.message.split('\n')[0])
  console.error(
    'Install with optional dependencies enabled or use a standalone md-explorer build.',
  )
  process.exitCode = 1
}
try {
  launch()
} catch (error) {
  fail(error)
}
