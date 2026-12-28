// Write plugin/vendor/wasm.json and NOTICES.txt for the tuned md_wasm.wasm and enforce the size budget. Run by
// packaging/wasm.sh: node packaging/wasm.mjs <built md_wasm.wasm> <tuned md_wasm.wasm>.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'

const LIMIT = 1_258_291 // 1.2 MiB
const ABI = 1
const [built, tuned] = process.argv.slice(2)
if (!built || !tuned) throw Error('usage: node packaging/wasm.mjs <built md_wasm.wasm> <tuned md_wasm.wasm>')

const bytes = readFileSync(tuned)
const before = statSync(built).size
if (bytes.length > LIMIT) {
  console.error(`md_wasm.wasm is ${bytes.length} bytes after wasm-opt, over the ${LIMIT} byte budget (1.2 MiB)`)
  process.exit(1)
}
const sha256 = createHash('sha256').update(bytes).digest('hex')

// The crates linked into the module: the artifacts cargo built for the wasm target (proc-macros and build
// scripts compile for the host and stay out).
const cargo = (args) => execFileSync('cargo', args, { encoding: 'utf8', maxBuffer: 256 << 20 })
const artifacts = cargo([
  'build',
  '--target',
  'wasm32-unknown-unknown',
  '--profile',
  'wasm',
  '--locked',
  '-p',
  'md-wasm',
  '--message-format=json',
])
const linked = new Set(
  artifacts
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
    .filter((m) => m.reason === 'compiler-artifact' && m.filenames.some((f) => f.includes('wasm32-unknown-unknown')))
    .map((m) => m.package_id),
)
const metadata = JSON.parse(cargo(['metadata', '--format-version', '1', '--locked']))
const packages = metadata.packages
  .filter((p) => linked.has(p.id) && !['md-wasm', 'reader-core'].includes(p.name))
  .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
const core = metadata.packages.find((p) => p.name === 'reader-core').version

const texts = (dir) =>
  readdirSync(dir)
    .filter((f) => /^(licen[sc]e|copying|unlicense|notice)/i.test(f))
    .sort()
    .flatMap((f) => {
      const full = join(dir, f)
      return statSync(full).isFile() ? [readFileSync(full, 'utf8')] : []
    })
const notices = packages.map((p) => {
  const files = texts(dirname(p.manifest_path))
  const head = `${p.name} ${p.version} — ${p.license ?? 'no license field'}${p.repository ? ` (${p.repository})` : ''}`
  return [head, ...files.map((t) => t.trim())].join('\n\n')
})
writeFileSync(
  'plugin/vendor/NOTICES.txt',
  [
    'md_wasm.wasm carries the Markdown core of the jreb.md-explorer plugin: reader-core (this repository) and these Rust crates.',
    ...notices,
    '',
    'Rust standard library — MIT or Apache-2.0 (https://github.com/rust-lang/rust)',
  ].join('\n\n') + '\n',
)
writeFileSync(
  'plugin/vendor/wasm.json',
  JSON.stringify({ core, abi: ABI, sha256, bytes: bytes.length }, null, 2) + '\n',
)
console.log(
  `md_wasm.wasm: ${before} bytes built, ${bytes.length} bytes after wasm-opt (budget ${LIMIT}); core ${core}, abi ${ABI}; ${packages.length} crates noticed`,
)
