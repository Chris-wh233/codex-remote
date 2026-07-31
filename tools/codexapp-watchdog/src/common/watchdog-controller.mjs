import { EventEmitter } from 'node:events'
import { ProcessSupervisor } from './process-supervisor.mjs'
import { probeEndpoint } from './health.mjs'
import { GitHubPublisher, validateGitHubConfig } from './github-publisher.mjs'
import { RestartBudget } from './recovery.mjs'

function timestamp(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

export class WatchdogController extends EventEmitter {
  constructor({
    config,
    supervisor = new ProcessSupervisor(),
    probe = probeEndpoint,
    publisher = new GitHubPublisher(),
    sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
    restartDelayMs = 2_000,
  }) {
    super()
    this.config = config
    this.supervisor = supervisor
    this.probe = probe
    this.publisher = publisher
    this.sleep = sleep
    this.restartDelayMs = restartDelayMs
    this.restartBudget = new RestartBudget()
    this.state = 'stopped'
    this.desiredRunning = false
    this.password = ''
    this.actualPort = config.port
    this.tunnelUrl = null
    this.announcedUrl = ''
    this.lastPublishedUrl = ''
    this.lastPublishError = ''
    this.publishPromise = null
    this.consecutiveFailures = 0
    this.nextCheckAt = null
    this.timer = null
    this.checkInProgress = false
    this.restartInProgress = false

    supervisor.on('bind', (port) => {
      this.actualPort = port
      if (!this.config.tunnel) this.scheduleCheck(2_000)
    })
    supervisor.on('tunnel', (url) => {
      this.tunnelUrl = url
      this.scheduleCheck(3_000)
    })
    supervisor.on('exit', ({ code, signal }) => {
      if (!this.desiredRunning || this.restartInProgress) return
      const detail = signal ? `signal ${signal}` : `code ${code}`
      void this.recover(`codexapp 意外退出（${detail}），正在重启。`)
    })
    supervisor.on('error', (error) => {
      if (!this.desiredRunning || this.restartInProgress) return
      void this.recover(`codexapp 进程错误（${error.message}），正在重启。`)
    })
  }

  async start(password = this.password) {
    if (this.desiredRunning || this.supervisor.running) throw new Error('Watchdog 已经处于运行状态。')
    if (this.config.tunnel && !password) throw new Error('启用 Tunnel 时必须输入密码。')
    this.password = password || ''
    this.desiredRunning = true
    this.state = 'starting'
    this.actualPort = this.config.port
    this.tunnelUrl = null
    this.announcedUrl = ''
    this.consecutiveFailures = 0
    this.restartBudget.reset()
    try {
      const pid = await this.supervisor.start(this.config, this.password)
      this.scheduleCheck(20_000)
      return pid
    } catch (error) {
      this.desiredRunning = false
      this.state = 'stopped'
      throw error
    }
  }

  async stop({ publishOffline = true } = {}) {
    this.desiredRunning = false
    this.clearSchedule()
    this.state = 'stopping'
    await this.supervisor.stop()
    if (this.publishPromise) await this.publishPromise.catch(() => {})
    if (publishOffline && this.lastPublishedUrl && validateGitHubConfig(this.config)) {
      try {
        await this.publisher.publish(this.config, 'offline', null)
      } catch (error) {
        this.emitNotice(`GitHub 离线状态更新失败：${error.message}`)
      }
    }
    this.state = 'stopped'
    this.tunnelUrl = null
    this.announcedUrl = ''
    this.lastPublishedUrl = ''
    this.nextCheckAt = null
  }

  async restart() {
    if (!this.desiredRunning) throw new Error('Watchdog 尚未启动。')
    await this.performRestart(false)
  }

  setIntervalMinutes(minutes) {
    this.config.intervalMinutes = minutes
    if (this.desiredRunning && this.state === 'running') this.scheduleCheck(minutes * 60_000)
  }

  scheduleCheck(delayMs) {
    if (!this.desiredRunning || this.restartInProgress) return
    this.clearSchedule()
    this.nextCheckAt = new Date(Date.now() + delayMs)
    this.timer = setTimeout(() => {
      this.timer = null
      this.nextCheckAt = null
      void this.runScheduledCheck()
    }, delayMs)
  }

  clearSchedule() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.nextCheckAt = null
  }

  async probeNow() {
    if (!this.supervisor.running) throw new Error('codexapp 尚未运行。')
    const local = await this.probe(`http://127.0.0.1:${this.actualPort}/`)
    let tunnel = null
    if (local.success && this.config.tunnel) {
      tunnel = this.tunnelUrl
        ? await this.probe(this.tunnelUrl)
        : { success: false, status: null, elapsedMs: 0, detail: '尚未捕获 Tunnel URL' }
    }
    return {
      local,
      tunnel,
      success: local.success && (!this.config.tunnel || tunnel?.success),
    }
  }

  async runScheduledCheck() {
    if (!this.desiredRunning || this.checkInProgress || this.restartInProgress) return
    this.checkInProgress = true
    try {
      const result = await this.probeNow()
      if (result.success) {
        this.consecutiveFailures = 0
        this.state = 'running'
        if (this.config.tunnel && this.tunnelUrl && this.announcedUrl !== this.tunnelUrl.href) {
          this.announcedUrl = this.tunnelUrl.href
          this.emit('online', this.tunnelUrl.href)
          this.publishOnline(this.tunnelUrl.href)
        }
        this.scheduleCheck(this.config.intervalMinutes * 60_000)
        return
      }

      this.consecutiveFailures += 1
      if (this.consecutiveFailures === 1) {
        this.scheduleCheck(10_000)
        return
      }
      await this.recover('Tunnel 已失效，正在重启 codexapp。')
    } catch (error) {
      this.emitNotice(`检测失败：${error.message}`)
      this.scheduleCheck(10_000)
    } finally {
      this.checkInProgress = false
    }
  }

  async recover(message) {
    if (!this.desiredRunning || this.restartInProgress) return
    if (!this.restartBudget.canRestart()) {
      this.state = 'paused'
      this.clearSchedule()
      this.emitNotice('30 分钟内已重启 5 次，自动恢复已暂停。')
      return
    }
    this.emitNotice(message)
    await this.performRestart(true)
  }

  async performRestart(automatic) {
    this.restartInProgress = true
    let restarted = false
    this.clearSchedule()
    this.state = 'restarting'
    try {
      await this.supervisor.stop()
      if (!this.desiredRunning) return
      await this.sleep(this.restartDelayMs)
      this.actualPort = this.config.port
      this.tunnelUrl = null
      this.announcedUrl = ''
      this.consecutiveFailures = 0
      if (automatic) this.restartBudget.record()
      await this.supervisor.start(this.config, this.password)
      this.state = 'starting'
      restarted = true
    } catch (error) {
      this.state = 'paused'
      this.emitNotice(`codexapp 重启失败：${error.message}`)
    } finally {
      this.restartInProgress = false
      if (restarted && this.desiredRunning) {
        this.scheduleCheck(this.tunnelUrl ? 3_000 : 20_000)
      }
    }
  }

  publishOnline(url) {
    if (!validateGitHubConfig(this.config) || this.lastPublishedUrl === url || this.publishPromise) return
    this.publishPromise = this.publisher.publish(this.config, 'online', url)
      .then(() => {
        this.lastPublishedUrl = url
        this.lastPublishError = ''
        this.emit('published', url)
      })
      .catch((error) => {
        if (this.lastPublishError !== error.message) {
          this.lastPublishError = error.message
          this.emitNotice(`GitHub 发布失败：${error.message}`)
        }
      })
      .finally(() => { this.publishPromise = null })
  }

  async publishNow() {
    if (!this.tunnelUrl) throw new Error('当前没有可发布的 Tunnel URL。')
    if (!validateGitHubConfig(this.config)) throw new Error('尚未配置 GitHub 仓库。')
    await this.publisher.publish(this.config, 'online', this.tunnelUrl.href)
    this.lastPublishedUrl = this.tunnelUrl.href
    return this.tunnelUrl.href
  }

  status() {
    return {
      state: this.state,
      pid: this.supervisor.pid,
      localUrl: this.supervisor.running ? `http://127.0.0.1:${this.actualPort}/` : null,
      tunnelUrl: this.tunnelUrl?.href ?? null,
      intervalMinutes: this.config.intervalMinutes,
      nextCheckAt: this.nextCheckAt?.toISOString() ?? null,
      cachedPassword: Boolean(this.password),
      github: this.config.githubRepository || null,
      restartCount: this.restartBudget.count,
    }
  }

  clearPassword() {
    if (this.desiredRunning) throw new Error('请先停止 Watchdog，再清除密码。')
    this.password = ''
  }

  cachePassword(password) {
    if (this.desiredRunning) throw new Error('Stop the Watchdog before changing the password.')
    if (!password) throw new Error('Password cannot be empty.')
    this.password = password
  }

  emitNotice(message) {
    this.emit('notice', `[${timestamp()}] ${message}`)
  }
}
