#!/usr/bin/env node

import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { tokenizeCommand, parseBoolean, parseInteger } from './src/common/command-parser.mjs'
import { loadConfig, publicConfig, saveConfig } from './src/common/config.mjs'
import { GitHubPublisher, validateGitHubConfig } from './src/common/github-publisher.mjs'
import { CLI_HELP, commandHelp, GENERAL_HELP } from './src/common/help.mjs'
import { platform } from './src/common/platform.mjs'
import { InteractiveTerminal } from './src/common/terminal.mjs'
import { WatchdogController } from './src/common/watchdog-controller.mjs'

const VALUE_OPTIONS = new Map([
  ['--port', 'port'],
  ['--interval', 'intervalMinutes'],
  ['--npx', 'npxCommand'],
  ['--gh', 'ghCommand'],
  ['--github-repo', 'githubRepository'],
  ['--github-branch', 'githubBranch'],
  ['--github-file', 'githubFile'],
  ['--config', 'configPath'],
])

export function parseCliArgs(argv) {
  const options = { start: false, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '-h' || argument === '--help') {
      options.help = true
      continue
    }
    if (argument === '--start') {
      options.start = true
      continue
    }
    if (argument === '--tunnel' || argument === '--no-tunnel') {
      options.tunnel = argument === '--tunnel'
      continue
    }
    const optionName = VALUE_OPTIONS.get(argument)
    if (!optionName) throw new Error(`Unknown option: ${argument}`)
    const value = argv[index + 1]
    if (value === undefined) throw new Error(`Missing value for ${argument}`)
    options[optionName] = value
    index += 1
  }
  return options
}

function applyCliOptions(config, options) {
  if (options.port !== undefined) config.port = parseInteger(options.port, 'port', 1, 65_535)
  if (options.intervalMinutes !== undefined) {
    config.intervalMinutes = parseInteger(options.intervalMinutes, 'interval', 1, 1_440)
  }
  if (options.tunnel !== undefined) config.tunnel = options.tunnel
  for (const name of ['npxCommand', 'ghCommand', 'githubRepository', 'githubBranch', 'githubFile']) {
    if (options[name] !== undefined) config[name] = options[name]
  }
}

function validateConfig(config) {
  config.port = parseInteger(config.port, 'port', 1, 65_535)
  config.intervalMinutes = parseInteger(config.intervalMinutes, 'interval', 1, 1_440)
  if (typeof config.tunnel !== 'boolean') config.tunnel = parseBoolean(config.tunnel)
  if (config.githubRepository) validateGitHubConfig(config)
}

function requireStopped(controller) {
  if (controller.desiredRunning || controller.supervisor.running) {
    throw new Error('Stop the watchdog before changing this setting.')
  }
}

function probeSummary(name, result) {
  if (!result) return `${name}: skipped`
  const status = result.status ? ` HTTP ${result.status}` : ''
  return `${name}: ${result.success ? 'healthy' : 'failed'}${status}, ${result.elapsedMs} ms (${result.detail})`
}

function stateSummary(status) {
  return [
    `state=${status.state}`,
    `pid=${status.pid ?? '-'}`,
    `local=${status.localUrl ?? '-'}`,
    `tunnel=${status.tunnelUrl ?? '-'}`,
    `interval=${status.intervalMinutes}m`,
    `nextCheck=${status.nextCheckAt ?? '-'}`,
    `passwordCached=${status.cachedPassword ? 'yes' : 'no'}`,
    `restarts=${status.restartCount}/5`,
  ].join('\n')
}

function timestamp() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseCliArgs(argv)
  if (options.help) {
    process.stdout.write(`${CLI_HELP}\n\n${GENERAL_HELP}\n`)
    return
  }

  const configPath = options.configPath
    ? path.resolve(options.configPath)
    : platform.defaultConfigPath()
  const config = await loadConfig(configPath)
  applyCliOptions(config, options)
  validateConfig(config)

  let environmentPassword = process.env.CODEXAPP_WATCHDOG_PASSWORD || ''
  delete process.env.CODEXAPP_WATCHDOG_PASSWORD

  const terminal = new InteractiveTerminal()
  const publisher = new GitHubPublisher()
  const controller = new WatchdogController({ config, publisher })
  let closing = false
  let closePromise = null

  const persist = async () => saveConfig(configPath, config)
  const start = async () => {
    let password = controller.password || environmentPassword
    if (config.tunnel && !password) password = await terminal.readSecret('Password: ')
    if (config.tunnel && !password) throw new Error('A password is required while tunnel mode is enabled.')
    const pid = await controller.start(password)
    environmentPassword = ''
    terminal.print(`codexapp started (PID ${pid}). Waiting for health verification.`)
  }

  const stop = async () => {
    if (!controller.desiredRunning && !controller.supervisor.running) {
      terminal.print('codexapp is already stopped.')
      return
    }
    await controller.stop()
    terminal.print('codexapp stopped.')
  }

  const setValue = async (name, values) => {
    const value = values.join(' ').trim()
    if (!name || !value) throw new Error('Usage: set <name> <value>')
    const candidate = { ...config }
    switch (name.toLowerCase()) {
      case 'port':
        requireStopped(controller)
        candidate.port = parseInteger(value, 'port', 1, 65_535)
        break
      case 'tunnel':
        requireStopped(controller)
        candidate.tunnel = parseBoolean(value)
        break
      case 'npx':
        requireStopped(controller)
        candidate.npxCommand = value.toLowerCase() === 'auto' ? '' : value
        break
      case 'gh':
        candidate.ghCommand = value.toLowerCase() === 'auto' ? 'gh' : value
        break
      case 'github-repo':
        candidate.githubRepository = ['none', 'off'].includes(value.toLowerCase()) ? '' : value
        break
      case 'github-branch':
        candidate.githubBranch = value
        break
      case 'github-file':
        candidate.githubFile = value
        break
      default:
        throw new Error(`Unknown setting: ${name}`)
    }
    if (candidate.githubRepository) validateGitHubConfig(candidate)
    Object.assign(config, candidate)
    await persist()
    terminal.print(`${name} updated.`)
  }

  const execute = async (tokens) => {
    const [rawCommand, ...args] = tokens
    const command = rawCommand.toLowerCase()
    switch (command) {
      case 'help':
        terminal.print(commandHelp(args[0]))
        return
      case 'start':
        await start()
        return
      case 'stop':
        await stop()
        return
      case 'restart':
        await controller.restart()
        terminal.print('codexapp restart requested.')
        return
      case 'status':
        terminal.print(stateSummary(controller.status()))
        return
      case 'url':
        terminal.print(controller.status().tunnelUrl ?? 'No verified tunnel URL is available.')
        return
      case 'check': {
        const result = await controller.probeNow()
        terminal.print(`${probeSummary('local', result.local)}\n${probeSummary('tunnel', result.tunnel)}`)
        return
      }
      case 'interval':
        if (!args.length) {
          terminal.print(`${config.intervalMinutes} minutes`)
          return
        }
        controller.setIntervalMinutes(parseInteger(args[0], 'interval', 1, 1_440))
        await persist()
        terminal.print(`Check interval set to ${config.intervalMinutes} minutes.`)
        return
      case 'password': {
        requireStopped(controller)
        const password = await terminal.readSecret('Password: ')
        if (!password) throw new Error('Password cannot be empty.')
        controller.cachePassword(password)
        terminal.print('Password cached in memory for this process.')
        return
      }
      case 'clear-password':
        controller.clearPassword()
        environmentPassword = ''
        terminal.print('Cached password cleared.')
        return
      case 'set':
        await setValue(args[0], args.slice(1))
        return
      case 'github-test': {
        const repository = await publisher.checkRepository(config)
        terminal.print(`GitHub access verified: ${repository}`)
        return
      }
      case 'publish': {
        const url = await controller.publishNow()
        terminal.print(`Published ${url}`)
        return
      }
      case 'config':
        terminal.print(JSON.stringify(publicConfig(config, configPath), null, 2))
        return
      case 'quit':
      case 'exit':
        await shutdown()
        return
      default:
        throw new Error(`Unknown command: ${rawCommand}. Run help for usage.`)
    }
  }

  const shutdown = () => {
    if (closePromise) return closePromise
    closing = true
    closePromise = (async () => {
      try {
        if (controller.desiredRunning || controller.supervisor.running) await controller.stop()
      } finally {
        environmentPassword = ''
        controller.password = ''
        terminal.close()
      }
    })()
    return closePromise
  }

  controller.on('notice', (message) => terminal.printEvent(message))
  controller.on('online', (url) => terminal.printEvent(`[${timestamp()}] Tunnel ready: ${url}`))
  controller.on('published', () => terminal.printEvent(`[${timestamp()}] Tunnel URL published to GitHub.`))

  terminal.rl.on('SIGINT', () => { void shutdown() })
  process.once('SIGINT', () => { void shutdown() })
  process.once('SIGTERM', () => { void shutdown() })

  terminal.print('CodexApp Watchdog')
  terminal.print('Run help to list commands. Healthy checks are silent.')

  try {
    if (options.start) await start()
    while (!closing) {
      let line
      try {
        line = await terminal.readCommand()
      } catch (error) {
        if (closing || error?.code === 'ERR_USE_AFTER_CLOSE') break
        throw error
      }
      if (closing) break
      let tokens
      try {
        tokens = tokenizeCommand(line)
        if (!tokens.length) continue
        await execute(tokens)
      } catch (error) {
        terminal.print(`Error: ${error.message}`)
      }
    }
  } finally {
    await shutdown()
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : ''
if (import.meta.url === invokedPath) {
  main().catch((error) => {
    process.stderr.write(`Fatal: ${error.message}\n`)
    process.exitCode = 1
  })
}
