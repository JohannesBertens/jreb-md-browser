import { spawnSync } from 'node:child_process'
for (const engine of ['legacy', 'rust']) {
  console.log('Testing', engine)
  const run = spawnSync(process.execPath, ['--test'], {
    env: { ...process.env, MD_TEST_ENGINE: engine },
    stdio: 'inherit',
  })
  if (run.status !== 0) process.exit(1)
}
