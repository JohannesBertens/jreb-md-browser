// Load md_wasm.wasm in Node and check the ABI against fixtures/: the nine checks of the spike (05-spike-wasm.md
// §3) plus the version, the panic trap and its isolation, need_text → texts → document and byte spans. Plain Node 22+, no
// dependencies. Usage: node crates/md-wasm/tools/smoke.mjs [path/to/md_wasm.wasm] (default plugin/vendor/).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const file = resolve(process.argv[2] ?? join(root, 'plugin/vendor/md_wasm.wasm'))
const bytes = readFileSync(file)
const wasmJson = existsSync(join(root, 'plugin/vendor/wasm.json'))
  ? JSON.parse(readFileSync(join(root, 'plugin/vendor/wasm.json'), 'utf8'))
  : undefined
const expected = JSON.parse(readFileSync(join(root, 'fixtures/expected.json'), 'utf8'))
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !detail ? '' : ': ' + detail))
}

// --- the wrapper a host writes once ---------------------------------------------------------
const module = new WebAssembly.Module(bytes)
const instance = new WebAssembly.Instance(module, {})
const e = instance.exports
const enc = new TextEncoder()
const dec = new TextDecoder()
const put = (s) => {
  const b = enc.encode(s)
  const p = e.mdx_alloc(b.length)
  new Uint8Array(e.memory.buffer, p, b.length).set(b)
  return [p, b.length]
}
// The length includes the trailing NUL; free with exactly that length.
const take = (p, len) => {
  const text = dec.decode(new Uint8Array(e.memory.buffer, p, len - 1))
  e.mdx_free(p, len)
  return text
}
const outLen = e.mdx_alloc(4)
const answer = (p) => JSON.parse(take(p, new Uint32Array(e.memory.buffer, outLen, 1)[0]))
const call = (h, method, args = {}) => {
  const [mp, ml] = put(method)
  const [ap, al] = put(JSON.stringify(args))
  const p = e.mdx_call(h, mp, ml, ap, al, outLen)
  e.mdx_free(mp, ml)
  e.mdx_free(ap, al)
  return answer(p)
}
const load = (h, args) => {
  const [ap, al] = put(JSON.stringify(args))
  const p = e.mdx_load(h, ap, al, outLen)
  e.mdx_free(ap, al)
  return answer(p)
}

// --- the fixture as a host lists and reads it -------------------------------------------------
function walk(dir, prefix = '', out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, prefix + name + '/', out)
    else out.push({ file: prefix + name, text: readFileSync(full, 'utf8') })
  }
  return out
}
const isNote = (file) => /\.(md|markdown|mdown)$/i.test(file)
const notes = walk(join(root, 'fixtures')).filter((f) => isNote(f.file))
const dirs = new Set(notes.flatMap((f) => f.file.split('/').slice(0, -1)))
const listing = {
  folder: 'fixtures',
  entries: [
    ...notes.map((f) => {
      const parts = f.file.split('/')
      return { dir: parts.slice(0, -1).join('/'), name: parts.at(-1), kind: 'file', len: Buffer.byteLength(f.text) }
    }),
    ...[...dirs].map((dir) => {
      const parts = dir.split('/')
      return { dir: parts.slice(0, -1).join('/'), name: parts.at(-1), kind: 'dir', len: 0 }
    }),
    // One attachment stands in for the fixture's images, which it has none of.
    { dir: '', name: 'pic.png', kind: 'file', len: 3 },
  ],
}
const texts = () => ({ files: notes.map((f) => ({ file: f.file, text: f.text })) })

// --- checks -------------------------------------------------------------------------------------
const names = WebAssembly.Module.exports(module).map((x) => x.name).sort()
check(
  'exports',
  JSON.stringify(names) ===
    JSON.stringify(
      ['memory', 'mdx_abi_version', 'mdx_alloc', 'mdx_call', 'mdx_core_version', 'mdx_drop', 'mdx_free', 'mdx_load', 'mdx_open'].sort(),
    ) && WebAssembly.Module.imports(module).length === 0,
  names.join(','),
)

const version = call(e.mdx_open(), 'version')
const coreVersion = dec.decode(new Uint8Array(e.memory.buffer, e.mdx_core_version()).subarray(0, 16)).split('\0')[0]
check('version.abi', version.abi === 1, JSON.stringify(version))
check('version.core', version.core === coreVersion, `${version.core} vs ${coreVersion}`)
check(
  'version.matchesWasmJson',
  wasmJson === undefined || (wasmJson.core === version.core && wasmJson.abi === 1),
  JSON.stringify(wasmJson),
)

const h = e.mdx_open()
const loaded = load(h, listing)
check('need', loaded.need?.length === notes.length && loaded.needBytes === notes.reduce((n, f) => n + Buffer.byteLength(f.text), 0) && loaded.partial === false, JSON.stringify(loaded))
const document = call(h, 'document', { file: 'README.md' })
check('need_text', document.error?.kind === 'need_text', JSON.stringify(document))
const read = call(h, 'texts', texts())
check('texts', read.revision === 2 && read.indexed === notes.length && read.partial === false, JSON.stringify(read))

const catalog = call(h, 'catalog', {})
check('files', JSON.stringify(catalog.files) === JSON.stringify(expected.files), JSON.stringify(catalog.files))
check('initial', catalog.initial === expected.initial, JSON.stringify(catalog.initial))
check('missing', Array.isArray(catalog.missing) && catalog.missing.length === 0 && catalog.partial === false, JSON.stringify(catalog))
check('media', JSON.stringify(catalog.media) === JSON.stringify([{ file: 'pic.png', mime: 'image/png' }]) && JSON.stringify(loaded.media) === JSON.stringify(catalog.media), JSON.stringify(catalog.media))

const page = call(h, 'document', { file: expected.target })
check('headings', JSON.stringify(page.outline?.map((x) => x.id)) === JSON.stringify(expected.headings), JSON.stringify(page.outline))
check('documentFields', typeof page.source === 'string' && page.length === Buffer.byteLength(page.source) && Array.isArray(page.definitions) && page.revision === 2 && page.file === expected.target, JSON.stringify(Object.keys(page ?? {})))
const tree = JSON.stringify(page.tree)
check('treeHasKinds', ['Properties', 'Ref', 'Heading', 'Fence', 'Bold', 'Break'].every((k) => tree.includes('"kind":"' + k + '"') || tree.includes('"kind":{"kind":"' + k + '"')), tree.slice(0, 200))
const math = call(h, 'document', { file: 'math.md' })
check('math', math.tree?.children?.[2]?.children?.[0]?.kind?.kind === 'Math' && math.tree.children[2].children[0].kind.display === true, JSON.stringify(math.tree?.children?.[2]))

const backlinks = call(h, 'search', { q: '', backlinks: expected.target })
check('backlinks', backlinks.results?.length === 1 && backlinks.results[0].excerpt.includes('the second setup') && backlinks.results[0].file === expected.initial, JSON.stringify(backlinks))
const source = notes.find((f) => f.file === expected.target).text
const bytesOf = Buffer.from(source, 'utf8')
const ranges = [[expected.query, 'a **special** phrase'], ['at&t', 'AT&amp;T'], ['東京', '東京']].every(([q, original]) => {
  const hit = call(h, 'search', { q }).results?.[0]
  return hit !== undefined && bytesOf.subarray(hit.start, hit.end).toString('utf8') === original
})
check('searchRanges', ranges)
const spilled = call(h, 'search', { q: 'second' })
check('searchFields', spilled.truncated === false && Array.isArray(spilled.skipped) && Array.isArray(spilled.missing) && spilled.partial === false && spilled.revision === 2, JSON.stringify(spilled))
// Tree spans are bytes: the Text node naming 東京 slices to the original characters.
const spans = []
;(function collect(n) {
  spans.push([n.span, n.kind])
  for (const c of n.children ?? []) collect(c)
})(page.tree)
const token = spans.find(([, k]) => typeof k === 'object' && k.text?.includes('東京'))?.[0]
check('byteSpans', !!token && bytesOf.subarray(token[0], token[1]).toString('utf8').includes('東京'), JSON.stringify(token))

const graph = call(h, 'graph', { file: 'README.md' })
check('graph', graph.nodes?.length === 2 && graph.nodes[0].display === 'fixtures' && JSON.stringify(graph.edges) === '[[0,1],[1,0]]', JSON.stringify(graph))
const dest = call(h, 'resolve', { file: 'README.md', raw: 'notes/Guide#Setup-1', wiki: true })
check('resolve', dest.kind === 'Local' && dest.file === 'notes/Guide.md' && dest.fragment === 'setup-1', JSON.stringify(dest))

// A host declares the library writable; the core runs the editing checks and the host writes.
const w = e.mdx_open()
load(w, { ...listing, writable: true })
call(w, 'texts', texts())
const draft = call(w, 'draft', { file: 'README.md' })
check(
  'writableDraft',
  draft.text === notes.find((f) => f.file === 'README.md').text && typeof draft.tag === 'string' && draft.crlf === false,
  JSON.stringify(draft).slice(0, 160),
)
const ok = call(w, 'check_save', { file: 'README.md', tag: draft.tag, text: draft.text })
const refused = call(w, 'check_save', { file: 'README.md', tag: draft.tag, text: '# Draft\r\n' })
check('writableCheckSave', ok.ok === true && refused.ok === false && refused.reason === 'Use LF in drafts', JSON.stringify([ok, refused]))
e.mdx_drop(w)
check(
  'readOnlyUnsupported',
  call(h, 'draft', { file: 'README.md' }).error?.kind === 'unsupported' &&
    call(h, 'check_save', { file: 'README.md', tag: '"x"', text: 'y' }).error?.kind === 'unsupported',
)
check('missingIsError', call(h, 'document', { file: 'missing.md' }).error?.kind === 'not_found')
check('unknownMethod', call(h, 'nope', {}).error?.kind === 'invalid')
// wasm32 has no unwinding: a panic aborts the instance with a trap, which the host maps to `panic`. The handle it
// ran on is gone afterwards; another handle opened before keeps working.
const other = e.mdx_open()
let trap = null
try {
  call(h, '__panic', {})
} catch (error) {
  trap = error
}
check('panicTraps', trap instanceof WebAssembly.RuntimeError && /unreachable/.test(trap.message), String(trap))
check('panicIsolated', call(h, 'version', {}).error?.kind === 'not_found' && call(other, 'version', {}).abi === 1)
e.mdx_drop(other)
check('staleHandle', call(9999, 'version', {}).error?.kind === 'not_found')
e.mdx_drop(h)
check('droppedHandle', call(h, 'version', {}).error?.kind === 'not_found')

const failed = results.filter((r) => !r.ok)
console.log(`${results.length - failed.length}/${results.length} checks passed on ${file} (${bytes.length} bytes)`)
process.exit(failed.length ? 1 : 0)
