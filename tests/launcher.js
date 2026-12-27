import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
export async function start(root, args = []) {
  const child = spawn(
    resolve(process.env.MD_BINARY ?? 'target/release/md-explorer'),
    ['web', '--no-open', ...args],
    { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] },
  )
  const server = {
    pid: child.pid,
    close: async () => {
      if (child.exitCode !== null || child.signalCode) return
      const done = once(child, 'exit')
      child.kill()
      await done
    },
  }
  const lines = createInterface({ input: child.stdout })
  const timeout = setTimeout(() => child.kill(), 10000)
  try {
    for await (const line of lines)
      if (line.startsWith('http://127.0.0.1:')) return { url: line, server }
    throw new Error('md-explorer exited before printing a URL')
  } finally {
    clearTimeout(timeout)
  }
}
