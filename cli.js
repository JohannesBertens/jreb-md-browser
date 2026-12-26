#!/usr/bin/env node
import open from 'open'
import { start } from './server.js'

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
