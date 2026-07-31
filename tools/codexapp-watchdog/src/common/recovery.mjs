export class RestartBudget {
  constructor(maximumRestarts = 5, windowMs = 30 * 60_000) {
    this.maximumRestarts = maximumRestarts
    this.windowMs = windowMs
    this.history = []
  }

  canRestart(now = Date.now()) {
    this.#prune(now)
    return this.history.length < this.maximumRestarts
  }

  record(now = Date.now()) {
    this.#prune(now)
    this.history.push(now)
  }

  reset() {
    this.history.length = 0
  }

  get count() {
    this.#prune(Date.now())
    return this.history.length
  }

  #prune(now) {
    const cutoff = now - this.windowMs
    while (this.history.length && this.history[0] < cutoff) this.history.shift()
  }
}
