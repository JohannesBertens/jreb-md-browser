import { networkInterfaces } from 'node:os'
import { createServer } from 'node:http'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import {
  basename,
  dirname,
  extname,
  join,
  relative,
  isAbsolute,
  sep,
} from 'node:path'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { render, catalog, markdown } from './markdown.js'
import { createIndex } from './search.js'
const { resolve } = createRequire(import.meta.url)
const assets = new Map([
  ['/~/reader.js', new URL('./web/reader.js', import.meta.url)],
  ['/~/style.css', new URL('./web/style.css', import.meta.url)],
  ['/~/syntax.css', resolve('highlight.js/styles/github.css')],
  ['/~/purify.js', join(dirname(resolve('dompurify')), 'purify.min.js')],
  ['/~/mermaid.js', join(dirname(resolve('mermaid')), 'mermaid.min.js')],
])
for (const font of ['source-serif-4', 'source-sans-3']) {
  assets.set(
    '/~/' + font + '.woff2',
    resolve(
      `@fontsource-variable/${font}/files/${font}-latin-wght-normal.woff2`,
    ),
  )
}
const types = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
}
const images = {
  '.png': 'png',
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.gif': 'gif',
  '.webp': 'webp',
  '.avif': 'avif',
  '.svg': 'svg+xml',
  '.bmp': 'bmp',
  '.ico': 'x-icon',
}
const allowed = (name) =>
  name && !name.startsWith('.') && name !== 'node_modules'
async function list(dir, prefix = '') {
  const files = []
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries.sort((a, b) =>
    a.name.localeCompare(b.name, 'en', { numeric: true }),
  )) {
    if (!allowed(entry.name)) continue
    const path = prefix + entry.name
    if (entry.isDirectory()) {
      const nested = await list(join(dir, entry.name), path + '/').catch(
        () => [],
      )
      for (const file of nested) files.push(file)
    } else if (
      entry.isFile() &&
      (markdown.test(path) || images[extname(path).toLowerCase()])
    )
      files.push(path)
  }
  return files
}

async function localFile(root, path) {
  if (path.includes('\\') || !path.split('/').every(allowed)) throw Error()
  const file = await realpath(join(root, path))
  const rel = relative(root, file)
  if (
    isAbsolute(rel) ||
    rel.split(sep).join('/') !== path ||
    !(await stat(file)).isFile()
  )
    throw Error()
  return file
}

export async function start(directory, { lan = false, port = 0 } = {}) {
  const root = await realpath(directory)
  async function scan() {
    const paths = await list(root)
    return { ...catalog(paths), inventory: JSON.stringify(paths) }
  }
  const read = async (path) => readFile(await localFile(root, path), 'utf8')
  const search = createIndex(
    scan,
    async (path) => {
      const info = await stat(await localFile(root, path), { bigint: true })
      return info.mtimeNs + ':' + info.ctimeNs + ':' + info.size
    },
    read,
  )
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https: http:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    )
    function send(type, body, status = 200) {
      res.writeHead(status, { 'Content-Type': type })
      res.end(body)
    }
    if (req.method !== 'GET' || !hosts.has(req.headers.host))
      return send('text/plain', 'Forbidden', 403)
    try {
      const request = new URL(req.url, url)
      const path = decodeURIComponent(request.pathname.slice(1))
      if (path === '~/search') {
        const query = request.searchParams.get('q')?.trim().slice(0, 256) || ''
        const target = request.searchParams.get('backlinks')
        return send(
          'application/json',
          JSON.stringify(query || target ? await search(query, target) : []),
        )
      }
      if (assets.has('/' + path))
        return send(
          types[extname(path)],
          await readFile(assets.get('/' + path)),
        )
      if (path === '~/index') {
        return send(
          'application/json',
          JSON.stringify({
            folder: basename(root),
            files: (await scan()).files,
          }),
        )
      }
      if (path.startsWith('~/page/') && markdown.test(path)) {
        const file = path.slice(7)
        return send(
          'application/json',
          JSON.stringify(render(await read(file), file, await scan())),
        )
      }
      if (!path || markdown.test(path))
        return send(
          'text/html; charset=utf-8',
          await readFile(new URL('./web/index.html', import.meta.url)),
        )
      const image = images[extname(path).toLowerCase()]
      if (image) {
        res.setHeader(
          'Content-Security-Policy',
          "sandbox; default-src 'none'; style-src 'unsafe-inline'",
        )
        return send(
          'image/' + image,
          await readFile(await localFile(root, path)),
        )
      }
    } catch {
      /* Missing and inaccessible files share the same response. */
    }
    send('text/plain', 'File not found', 404)
  })
  server.listen(port, lan ? '0.0.0.0' : '127.0.0.1')
  await once(server, 'listening')
  const url = `http://127.0.0.1:${server.address().port}/`
  const hosts = new Set([new URL(url).host])
  if (lan)
    for (const entry of Object.values(networkInterfaces()).flat()) {
      if (entry.family === 'IPv4')
        hosts.add(entry.address + ':' + server.address().port)
    }
  return { server, url, hosts }
}
