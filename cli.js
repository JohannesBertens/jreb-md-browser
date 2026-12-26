#!/usr/bin/env node
import open from 'open'
import { start } from './server.js'

if (process.argv.slice(2).includes('tui')) {
  console.error(
    'Terminal mode needs the native md-explorer build. See the README for build instructions.',
  )
  process.exit(1)
}
const lan = process.argv.includes('--lan')
const { url, hosts } = await start(process.cwd(), { lan })
if (lan)
  console.log(
    'Network access enabled',
    Array.from(hosts, (host) => 'http://' + host + '/').join(' '),
  )
console.log(`Reading ${process.cwd()}\n${url}\nPress Ctrl+C to stop.`)
if (!process.argv.includes('--no-open')) {
  try {
    await open(url, { wait: true })
  } catch {
    console.log('Open the URL above in your browser.')
  }
}
