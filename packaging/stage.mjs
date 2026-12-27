import { copyFile, mkdir, writeFile, readFile, chmod } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { binary, target, targets } from './platform.js'
import { join, resolve } from 'node:path'

const {
  name,
  version,
  repository,
  description,
  engines,
  bin,
  files,
  optionalDependencies: github,
} = JSON.parse(await readFile('package.json'))
const platform = target()
if (!targets.includes(platform)) throw Error('Unsupported target: ' + platform)
const [os, cpu] = platform.split('-')
const source = resolve('target/release', binary)
if (
  execFileSync(source, ['--version'], { encoding: 'utf8' }).trim() !==
  'md-explorer ' + version
)
  throw Error('Rebuild the matching release first')
const optionalDependencies = Object.fromEntries(
  targets.map((t) => [name + '-' + t, version]),
)
for (const pkg of Object.keys(optionalDependencies)) {
  const url = `https://github.com/${repository.slice('github:'.length)}/releases/download/v${version}/${pkg}-${version}.tgz`
  if (github[pkg] !== url) throw Error('Update the release URL for ' + pkg)
}
async function stage(dir, metadata) {
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify(
      { name, version, repository, description, ...metadata },
      null,
      2,
    ) + '\n',
  )
}
await stage('dist/native', {
  name: name + '-' + platform,
  os: [os],
  cpu: [cpu],
  libc: os === 'linux' ? ['glibc'] : undefined,
  files: [binary, 'NOTICES.txt'],
})
await copyFile(source, join('dist/native', binary))
await chmod(join('dist/native', binary), 0o755)
const packages = [
  '@highlightjs/cdn-assets',
  'mermaid',
  'dompurify',
  '@fontsource-variable/source-serif-4',
  '@fontsource-variable/source-sans-3',
]
const licenses = await Promise.all(
  packages.map(
    async (p) =>
      p + '\n' + (await readFile(join('node_modules', p, 'LICENSE'), 'utf8')),
  ),
)
await writeFile('dist/native/NOTICES.txt', licenses.join('\n\n'))
await stage('dist/launcher', {
  engines,
  bin,
  type: 'module',
  optionalDependencies,
  files,
})
await mkdir('dist/launcher/packaging', { recursive: true })
for (const path of files) await copyFile(path, join('dist/launcher', path))
await copyFile('README.md', 'dist/launcher/README.md')
