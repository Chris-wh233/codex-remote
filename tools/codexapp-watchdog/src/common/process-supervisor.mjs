import { EventEmitter } from 'node:events'
import { spawn } from 'node:child_process'
import { platform } from './platform.mjs'

const ANSI_PATTERN = /\x1B\[[0-?]*[ -/]*[@-~]/gu
const TUNNEL_PATTERN = /Tunnel:\s+(https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com)\b/iu
const BIND_PATTERN = /Bind:\s+http:\/\/0\.0\.0\.0:(\d+)\b/iu

export function parseTunnelUrl(line) {
  const match = String(line ?? '').match(TUNNEL_PATTERN)
  if (!match) return null
  const url = new URL(match[1])
  return url.hostname.toLowerCase() === 'api.trycloudflare.com' ? null : url
}

export function parseBoundPort(line) {
  const match = String(line ?? '').match(BIND_PATTERN)
  return match ? Number(match[1]) : null
}

async function waitForClose(child, timeoutMs) {
  if (child.exitCode !== null) return
  await new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timeout)
      child.off('close', finish)
      resolve()
    }
    const timeout = setTimeout(finish, timeoutMs)
    child.once('close', finish)
    if (child.exitCode !== null) finish()
  })
}

export class ProcessSupervisor extends EventEmitter {
  constructor(adapter = platform) {
    super()
    this.adapter = adapter
    this.child = null
    this.stopping = false
    this.recentOutput = []
  }

  get running() {
    return Boolean(this.child && this.child.exitCode === null)
  }

  get pid() {
    return this.running ? this.child.pid : null
  }

  async start(config, password) {
    if (this.running) throw new Error('codexapp 已经在运行。')
    const launch = await this.adapter.resolveNpxLaunch(config)
    const args = [
      ...launch.prefixArgs,
      '--yes',
      'codexapp',
      '--port',
      String(config.port),
      '--sandbox-mode',
      'workspace-write',
      '--approval-policy',
      'on-request',
      '--no-open',
    ]
    if (config.tunnel) args.push('--tunnel', '--password', password)
    else args.push('--no-tunnel', password ? '--password' : '--no-password', ...(password ? [password] : []))

    this.stopping = false
    this.recentOutput = []
    const child = spawn(launch.command, args, {
      ...this.adapter.childSpawnOptions(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    this.child = child
    this.#consume(child.stdout)
    this.#consume(child.stderr)
    child.once('error', (error) => {
      if (this.child === child && !this.stopping) this.emit('error', error)
    })
    child.once('close', (code, signal) => {
      if (this.child !== child) return
      this.child = null
      if (!this.stopping) this.emit('exit', { code, signal, output: [...this.recentOutput] })
    })
    return child.pid
  }

  async stop() {
    const child = this.child
    if (!child) return
    this.stopping = true
    try {
      await this.adapter.stopProcessTree(child)
      await waitForClose(child, 5_000)
    } finally {
      if (this.child === child) this.child = null
    }
  }

  #consume(stream) {
    stream.setEncoding('utf8')
    let pending = ''
    stream.on('data', (chunk) => {
      pending += chunk
      const lines = pending.split(/\r?\n/u)
      pending = lines.pop() ?? ''
      for (const line of lines) this.#handleLine(line)
    })
    stream.on('end', () => {
      if (pending) this.#handleLine(pending)
    })
  }

  #handleLine(rawLine) {
    const line = rawLine.replace(ANSI_PATTERN, '').trim()
    if (!line) return
    this.recentOutput.push(line)
    if (this.recentOutput.length > 30) this.recentOutput.shift()
    const tunnelUrl = parseTunnelUrl(line)
    if (tunnelUrl) this.emit('tunnel', tunnelUrl)
    const boundPort = parseBoundPort(line)
    if (boundPort) this.emit('bind', boundPort)
  }
}
