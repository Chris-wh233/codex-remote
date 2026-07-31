import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

export const DEFAULT_CONFIG = Object.freeze({
  port: 5900,
  intervalMinutes: 5,
  tunnel: true,
  npxCommand: '',
  ghCommand: 'gh',
  githubRepository: '',
  githubBranch: 'main',
  githubFile: 'codexapp-tunnel.json',
})

export async function loadConfig(configPath) {
  try {
    const parsed = JSON.parse(await readFile(configPath, 'utf8'))
    return { ...DEFAULT_CONFIG, ...parsed }
  } catch (error) {
    if (error?.code === 'ENOENT') return { ...DEFAULT_CONFIG }
    throw new Error(`无法读取配置文件 ${configPath}: ${error.message}`)
  }
}

export async function saveConfig(configPath, config) {
  await mkdir(path.dirname(configPath), { recursive: true })
  const temporaryPath = `${configPath}.${process.pid}.tmp`
  const persisted = {
    port: config.port,
    intervalMinutes: config.intervalMinutes,
    tunnel: config.tunnel,
    npxCommand: config.npxCommand,
    ghCommand: config.ghCommand,
    githubRepository: config.githubRepository,
    githubBranch: config.githubBranch,
    githubFile: config.githubFile,
  }
  await writeFile(temporaryPath, `${JSON.stringify(persisted, null, 2)}\n`, 'utf8')
  await rename(temporaryPath, configPath)
}

export function publicConfig(config, configPath) {
  return {
    configPath,
    port: config.port,
    intervalMinutes: config.intervalMinutes,
    tunnel: config.tunnel,
    npxCommand: config.npxCommand || '(auto)',
    github: config.githubRepository
      ? `${config.githubRepository}@${config.githubBranch}:${config.githubFile}`
      : 'off',
  }
}
