#!/usr/bin/env node
import { createRequire } from 'node:module'
import { launch, binary, target, targets } from './packaging/platform.js'

const require = createRequire(import.meta.url)
const platform = target()
const pkg = 'jreb-md-browser-' + platform
function installed() {
  if (!targets.includes(platform))
    throw Error('Unsupported platform ' + platform)
  const version = require('./package.json').version
  if (require(pkg + '/package.json').version !== version)
    throw Error('Expected ' + pkg + '@' + version)
  return require.resolve(pkg + '/' + binary)
}
function fail(error) {
  console.error('md-explorer:', error.message.split('\n')[0])
  console.error(
    'Install with optional dependencies enabled or use a standalone md-explorer build.',
  )
  process.exitCode = 1
}
try {
  launch(installed())
} catch (error) {
  fail(error)
}
