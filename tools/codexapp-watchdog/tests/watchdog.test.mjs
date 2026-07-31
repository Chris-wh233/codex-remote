import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { tokenizeCommand, parseBoolean, parseInteger } from '../src/common/command-parser.mjs'
import { saveConfig } from '../src/common/config.mjs'
import { createStatusDocument, validateGitHubConfig } from '../src/common/github-publisher.mjs'
import { isHealthyCodexResponse } from '../src/common/health.mjs'
import { ProcessSupervisor, parseBoundPort, parseTunnelUrl } from '../src/common/process-supervisor.mjs'
import { RestartBudget } from '../src/common/recovery.mjs'
import { WatchdogController } from '../src/common/watchdog-controller.mjs'
import { parseCliArgs } from '../watchdog.mjs'

const BASE_CONFIG = {
  port: 5900,
  intervalMinutes: 5,
  tunnel: true,
  npxCommand: '',
  ghCommand: 'gh',
  githubRepository: '',
  githubBranch: 'main',
  githubFile: 'codexapp-tunnel.json',
}

test('terminal command parser supports quoted paths and validation', () => {
  assert.deepEqual(tokenizeCommand('set npx "C:\\Program Files\\nodejs\\npx.cmd"'), [
    'set',
    'npx',
    'C:\\Program Files\\nodejs\\npx.cmd',
  ])
  assert.equal(parseBoolean('on'), true)
  assert.equal(parseBoolean('OFF'), false)
  assert.equal(parseInteger('15', 'interval', 1, 60), 15)
  assert.throws(() => tokenizeCommand('set npx "unfinished'), /引号/u)
  assert.throws(() => parseInteger('0', 'interval', 1, 60))
})

test('CLI argument parser recognizes cross-platform options', () => {
  assert.deepEqual(parseCliArgs([
    '--start', '--port', '6000', '--interval', '3', '--no-tunnel', '--github-repo', 'owner/repo',
  ]), {
    start: true,
    help: false,
    port: '6000',
    intervalMinutes: '3',
    tunnel: false,
    githubRepository: 'owner/repo',
  })
  assert.throws(() => parseCliArgs(['--unknown']), /Unknown option/u)
})

test('CodexApp output parsing rejects the Cloudflare API endpoint', () => {
  assert.equal(parseBoundPort('Bind: http://0.0.0.0:5900'), 5900)
  assert.equal(parseTunnelUrl('Tunnel: https://api.trycloudflare.com'), null)
  assert.equal(parseTunnelUrl('Tunnel: https://quiet-sun.trycloudflare.com')?.href,
    'https://quiet-sun.trycloudflare.com/')
})

test('health marker requires both an accepted status and Codex page title', () => {
  assert.equal(isHealthyCodexResponse(200, '<title>Codex Web</title>'), true)
  assert.equal(isHealthyCodexResponse(302, '<TITLE>CODEX WEB</TITLE>'), true)
  assert.equal(isHealthyCodexResponse(503, '<title>Codex Web</title>'), false)
  assert.equal(isHealthyCodexResponse(200, '<title>Other</title>'), false)
})

test('restart budget caps automatic recovery in a rolling window', () => {
  const budget = new RestartBudget(2, 1_000)
  budget.record(1_000)
  budget.record(1_100)
  assert.equal(budget.canRestart(1_200), false)
  assert.equal(budget.canRestart(2_101), true)
})

test('saved config and published status never include a password', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'codexapp-watchdog-config-'))
  try {
    const configPath = path.join(directory, 'config.json')
    await saveConfig(configPath, { ...BASE_CONFIG, password: 'must-not-persist' })
    const text = await readFile(configPath, 'utf8')
    assert.doesNotMatch(text, /must-not-persist|password/iu)
    const status = createStatusDocument('online', 'https://quiet-sun.trycloudflare.com')
    assert.equal(status.url, 'https://quiet-sun.trycloudflare.com')
    assert.equal(Object.hasOwn(status, 'password'), false)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('GitHub settings require owner/repository and a safe relative file', () => {
  assert.equal(validateGitHubConfig({ ...BASE_CONFIG, githubRepository: '' }), false)
  assert.equal(validateGitHubConfig({ ...BASE_CONFIG, githubRepository: 'owner/repo' }), true)
  assert.throws(() => validateGitHubConfig({
    ...BASE_CONFIG,
    githubRepository: 'owner/repo',
    githubFile: '../outside.json',
  }))
})

class FakeSupervisor extends EventEmitter {
  constructor() {
    super()
    this.running = false
    this.pid = null
    this.starts = 0
    this.stops = 0
  }

  async start() {
    this.starts += 1
    this.running = true
    this.pid = 10_000 + this.starts
    return this.pid
  }

  async stop() {
    this.stops += 1
    this.running = false
    this.pid = null
  }
}

test('startup schedules a probe even when no tunnel URL is printed', async () => {
  const supervisor = new FakeSupervisor()
  const controller = new WatchdogController({
    config: { ...BASE_CONFIG },
    supervisor,
    sleep: async () => {},
  })
  await controller.start('secret')
  assert.equal(controller.state, 'starting')
  assert.ok(controller.nextCheckAt instanceof Date)
  assert.ok(controller.nextCheckAt.getTime() - Date.now() > 15_000)
  await controller.stop({ publishOffline: false })
})

test('one failed check is silent and two failed checks trigger one restart', async () => {
  const supervisor = new FakeSupervisor()
  const failedProbe = async () => ({ success: false, status: null, elapsedMs: 1, detail: 'offline' })
  const controller = new WatchdogController({
    config: { ...BASE_CONFIG },
    supervisor,
    probe: failedProbe,
    sleep: async () => {},
    restartDelayMs: 0,
  })
  const notices = []
  controller.on('notice', (notice) => notices.push(notice))
  await controller.start('secret')
  controller.clearSchedule()

  await controller.runScheduledCheck()
  assert.equal(notices.length, 0)
  assert.equal(supervisor.starts, 1)
  controller.clearSchedule()

  await controller.runScheduledCheck()
  assert.equal(notices.length, 1)
  assert.match(notices[0], /Tunnel/u)
  assert.equal(supervisor.starts, 2)
  assert.equal(supervisor.stops, 1)
  assert.ok(controller.nextCheckAt instanceof Date)
  controller.clearSchedule()
  await controller.stop({ publishOffline: false })
})

test('process supervisor captures state lines without forwarding child logs', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'codexapp-watchdog-child-'))
  const scriptPath = path.join(directory, 'fake-npx.mjs')
  await writeFile(scriptPath, [
    "process.stdout.write('ordinary child log\\n')",
    "process.stdout.write('Bind: http://0.0.0.0:5900\\n')",
    "process.stderr.write('Tunnel: https://quiet-sun.trycloudflare.com\\n')",
    'setInterval(() => {}, 1_000)',
  ].join('\n'), 'utf8')

  const adapter = {
    async resolveNpxLaunch() {
      return { command: process.execPath, prefixArgs: [scriptPath] }
    },
    childSpawnOptions() {
      return { windowsHide: true }
    },
    async stopProcessTree(child) {
      child.kill('SIGTERM')
    },
  }
  const supervisor = new ProcessSupervisor(adapter)
  try {
    const bindEvent = once(supervisor, 'bind')
    const tunnelEvent = once(supervisor, 'tunnel')
    await supervisor.start(BASE_CONFIG, 'secret')
    assert.deepEqual(await bindEvent, [5900])
    assert.equal((await tunnelEvent)[0].href, 'https://quiet-sun.trycloudflare.com/')
    assert.ok(supervisor.recentOutput.includes('ordinary child log'))
  } finally {
    await supervisor.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

test('terminal remains available for commands while the program is running', { timeout: 15_000 }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'codexapp-watchdog-terminal-'))
  const configPath = path.join(directory, 'config.json')
  const entryPath = path.resolve('tools/codexapp-watchdog/watchdog.mjs')
  const child = spawn(process.execPath, [entryPath, '--no-tunnel', '--config', configPath], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let output = ''
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })

  const waitForOutput = async (text) => {
    if (output.includes(text)) return
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanup()
        reject(new Error(`Timed out waiting for ${JSON.stringify(text)}. Output: ${output}`))
      }, 5_000)
      const inspect = () => {
        if (!output.includes(text)) return
        cleanup()
        resolve()
      }
      const cleanup = () => {
        clearTimeout(timeout)
        child.stdout.off('data', inspect)
        child.stderr.off('data', inspect)
      }
      child.stdout.on('data', inspect)
      child.stderr.on('data', inspect)
    })
  }

  try {
    await waitForOutput('Run help to list commands.')
    child.stdin.write('status\n')
    await waitForOutput('state=stopped')
    child.stdin.write('interval 2\n')
    await waitForOutput('Check interval set to 2 minutes.')
    child.stdin.write('help set\n')
    await waitForOutput('set names:')
    child.stdin.write('quit\n')
    const [code] = await once(child, 'close')
    assert.equal(code, 0)
    assert.doesNotMatch(output, /Fatal:/u)
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM')
    await rm(directory, { recursive: true, force: true })
  }
})
