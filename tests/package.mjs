import { spawn, execFileSync, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { binary } from '../packaging/platform.js'
const cwd = await mkdtemp(join(tmpdir(), 'md-install-'))
const options = {
  cwd,
  encoding: 'utf8',
  env: {
    ...process.env,
    npm_config_cache: join(cwd, 'cache'),
    npm_config_offline: 'true',
  },
}
const npm = (...args) => execFileSync('npm', args, options).trim()
try {
  const tarballs = ['native', 'launcher'].map((name) =>
    npm('pack', '--silent', resolve('dist', name)),
  )
  await writeFile(join(cwd, 'README.md'), '# Isolated test')
  await writeFile(join(cwd, 'package.json'), '{}')
  npm(
    'install',
    '--ignore-scripts',
    '--no-audit',
    ...tarballs.map((t) => './' + t),
  )
  const bin = join(cwd, 'node_modules/.bin/md-explorer')
  const expected = execFileSync(
    resolve('dist/native', binary),
    ['--version'],
    options,
  ).trim()
  assert.equal(npm('exec', '--', 'jreb-md-browser', '--version'), expected)
  assert.equal(
    npm('exec', '--package=jreb-md-browser', '--', 'md-explorer', '--version'),
    expected,
  )
  for (const args of [['tui'], ['tui', '--lan'], ['web', '--invalid']]) {
    const result = spawnSync(bin, args, options)
    assert.equal(result.status, 1)
    assert.match(
      result.stderr,
      /interactive terminal|require web mode|Invalid argument/,
    )
  }
  if (process.env.MD_TEST_PTY)
    execFileSync('python3', ['tests/terminal.py', bin, '--launcher'], {
      stdio: 'inherit',
    })
  const child = spawn(bin, ['--no-open'], options)
  const timer = setTimeout(() => child.kill('SIGTERM'), 10000)
  try {
    const output = createInterface({ input: child.stdout })
    const [url] = await once(output, 'line')
    assert.deepEqual((await (await fetch(url + '~/v2/index')).json()).files, [
      'README.md',
    ])
    const done = once(child, 'exit')
    child.kill('SIGINT')
    assert.deepEqual(await done, [null, 'SIGINT'])
  } finally {
    clearTimeout(timer)
    child.kill()
  }
  console.log(
    'Offline npm installation, working directory, arguments and interrupt passed',
  )
} finally {
  await rm(cwd, { recursive: true, force: true })
}
