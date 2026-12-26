import { readFileSync } from 'node:fs'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const n = Number(process.argv[2])
const dir = await mkdtemp(join(tmpdir(), 'jreb-bench-'))
for (let i = 0; i < n; i++)
  await writeFile(
    join(dir, i + '.md'),
    '# Page ' +
      i +
      '\n\nSee [[0]] and [other](1.md).\n\n' +
      'Paragraph of ordinary text for search. '.repeat(24) +
      '\n\nTarget ' +
      i,
  )
const now = () => performance.now()
const rss = () =>
  Math.round(
    Number(
      readFileSync(
        '/proc/' + (server.pid ?? process.pid) + '/status',
        'utf8',
      ).match(/VmRSS:\s*(\d+)/)[1],
    ) / 1024,
  )
const began = now()
const { start } = await import('./launcher.js')
const { url, server } = await start(dir)
const listening = now()
const get = async (path) => (await fetch(url + '~/' + path)).json()
await get('index')
await get('page/0.md')
const ready = now(),
  initial = rss()
const hits = await get('search?q=target%20' + (n - 1))
const searched = now(),
  after = rss()
await get('search?q=target%20' + (n - 1))
console.log({
  n,
  listen: Math.round(listening - began),
  ready: Math.round(ready - began),
  first: Math.round(searched - ready),
  second: Math.round(now() - searched),
  initial,
  after,
  hits: hits.length,
})
server.close()
await rm(dir, { recursive: true })
