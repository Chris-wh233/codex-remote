import { access } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

async function exists(candidate) {
  try {
    await access(candidate)
    return true
  } catch {
    return false
  }
}

async function findWithWhere(executable) {
  return new Promise((resolve) => {
    const child = spawn('where.exe', [executable], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    let output = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { output += chunk })
    child.once('error', () => resolve([]))
    child.once('close', (code) => {
      resolve(code === 0 ? output.split(/\r?\n/u).filter(Boolean) : [])
    })
  })
}

async function npxCliFromCommand(command) {
  const extension = path.extname(command).toLowerCase()
  if (['.js', '.mjs', '.cjs'].includes(extension) && await exists(command)) {
    return command
  }

  const commandPaths = extension === '.cmd' && path.isAbsolute(command)
    ? [command]
    : await findWithWhere(extension ? command : `${command}.cmd`)
  for (const commandPath of commandPaths) {
    const candidate = path.join(path.dirname(commandPath), 'node_modules', 'npm', 'bin', 'npx-cli.js')
    if (await exists(candidate)) return candidate
  }
  return null
}

export async function resolveNpxLaunch(config) {
  const configured = String(config.npxCommand || '').trim()
  if (configured) {
    const extension = path.extname(configured).toLowerCase()
    if (extension === '.exe') return { command: configured, prefixArgs: [] }
    const configuredCli = await npxCliFromCommand(configured)
    if (configuredCli) return { command: process.execPath, prefixArgs: [configuredCli] }
    throw new Error(`无法从 ${configured} 定位 npx-cli.js。`)
  }

  const candidates = [
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js'),
    path.resolve(path.dirname(process.execPath), '..', 'node_modules', 'npm', 'bin', 'npx-cli.js'),
  ]
  for (const candidate of candidates) {
    if (await exists(candidate)) return { command: process.execPath, prefixArgs: [candidate] }
  }

  const discovered = await npxCliFromCommand('npx')
  if (discovered) return { command: process.execPath, prefixArgs: [discovered] }
  throw new Error('找不到 npx。请安装 Node.js/npm，或执行 set npx <npx.cmd路径>。')
}

export function childSpawnOptions() {
  return { detached: false, windowsHide: true }
}

export async function stopProcessTree(child) {
  if (!child?.pid || child.exitCode !== null) return
  await new Promise((resolve) => {
    const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    })
    killer.once('error', () => resolve())
    killer.once('close', () => resolve())
  })
}

export function defaultConfigPath() {
  const root = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  return path.join(root, 'CodexAppWatchdog', 'config.json')
}
