import os from 'node:os'
import path from 'node:path'

export async function resolveNpxLaunch(config) {
  return {
    command: String(config.npxCommand || '').trim() || 'npx',
    prefixArgs: [],
  }
}

export function childSpawnOptions() {
  return { detached: true, windowsHide: false }
}

function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error
  }
}

export async function stopProcessTree(child) {
  if (!child?.pid || child.exitCode !== null) return
  signalGroup(child.pid, 'SIGTERM')
  const deadline = Date.now() + 5_000
  while (child.exitCode === null && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  if (child.exitCode === null) signalGroup(child.pid, 'SIGKILL')
}

export function defaultConfigPath() {
  const root = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  return path.join(root, 'codexapp-watchdog', 'config.json')
}
