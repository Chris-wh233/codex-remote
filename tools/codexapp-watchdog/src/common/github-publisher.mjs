import { spawn } from 'node:child_process'

const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u

export function normalizeRepositoryPath(filePath) {
  return String(filePath ?? '').trim().replaceAll('\\', '/').replace(/^\/+/, '')
}

export function validateGitHubConfig(config) {
  const repository = String(config.githubRepository ?? '').trim()
  if (!repository) return false
  if (!REPOSITORY_PATTERN.test(repository)) {
    throw new Error('GitHub 仓库必须使用 owner/repository 格式。')
  }
  if (!String(config.githubBranch ?? '').trim()) throw new Error('GitHub 分支不能为空。')
  const filePath = normalizeRepositoryPath(config.githubFile)
  if (!filePath || filePath.startsWith('../') || filePath.includes('/../') || filePath.includes(':')) {
    throw new Error('GitHub 文件必须是仓库内的相对路径。')
  }
  return true
}

export function createStatusDocument(status, tunnelUrl, now = new Date()) {
  return {
    status,
    url: tunnelUrl ? String(tunnelUrl) : null,
    updatedAtUtc: now.toISOString(),
    source: 'CodexApp Watchdog',
  }
}

function escapeRepositoryPath(filePath) {
  return normalizeRepositoryPath(filePath).split('/').map(encodeURIComponent).join('/')
}

async function runGh(command, args, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command || 'gh', args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    const timeout = setTimeout(() => {
      child.kill()
      reject(new Error('GitHub CLI 请求超过 30 秒。'))
    }, timeoutMs)
    child.once('error', (error) => {
      clearTimeout(timeout)
      reject(new Error(`无法启动 GitHub CLI: ${error.message}`))
    })
    child.once('close', (code) => {
      clearTimeout(timeout)
      resolve({ code, stdout, stderr })
    })
  })
}

function ensureSuccess(result, context) {
  if (result.code === 0) return
  const detail = (result.stderr || result.stdout || '').trim()
  throw new Error(`${context}: ${detail || `gh exited with ${result.code}`}`)
}

function isNotFound(result) {
  const combined = `${result.stdout}\n${result.stderr}`
  return /HTTP 404|Not Found/iu.test(combined)
}

export class GitHubPublisher {
  async checkRepository(config) {
    validateGitHubConfig(config)
    const result = await runGh(config.ghCommand, [
      'api',
      `repos/${config.githubRepository.trim()}`,
      '--jq',
      '.full_name',
    ])
    ensureSuccess(result, '无法访问 GitHub 仓库')
    return result.stdout.trim()
  }

  async publish(config, status, tunnelUrl) {
    if (!validateGitHubConfig(config)) return false
    const repository = config.githubRepository.trim()
    const branch = config.githubBranch.trim()
    const apiPath = `repos/${repository}/contents/${escapeRepositoryPath(config.githubFile)}`
    const existing = await runGh(config.ghCommand, [
      'api',
      `${apiPath}?ref=${encodeURIComponent(branch)}`,
      '--jq',
      '.sha',
    ])
    let sha = ''
    if (existing.code === 0) sha = existing.stdout.trim()
    else if (!isNotFound(existing)) ensureSuccess(existing, '无法读取远端状态文件')

    const document = createStatusDocument(status, tunnelUrl)
    const content = Buffer.from(`${JSON.stringify(document, null, 2)}\n`, 'utf8').toString('base64')
    const args = [
      'api',
      '--method',
      'PUT',
      apiPath,
      '-f',
      'message=Update CodexApp tunnel status',
      '-f',
      `content=${content}`,
      '-f',
      `branch=${branch}`,
    ]
    if (sha) args.push('-f', `sha=${sha}`)
    const updated = await runGh(config.ghCommand, args)
    ensureSuccess(updated, '无法更新远端状态文件')
    return true
  }
}
