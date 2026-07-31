import { Writable } from 'node:stream'
import { clearLine, cursorTo } from 'node:readline'
import { createInterface } from 'node:readline/promises'

export class InteractiveTerminal {
  constructor(input = process.stdin, output = process.stdout) {
    this.input = input
    this.output = output
    this.awaitingCommand = false
    this.secretMode = false
    this.pendingEvents = []
    this.promptText = 'watchdog> '
    this.outputProxy = new Writable({
      write: (chunk, encoding, callback) => {
        if (!this.secretMode) this.output.write(chunk, encoding)
        callback()
      },
    })
    this.outputProxy.isTTY = output.isTTY
    this.outputProxy.columns = output.columns
    this.rl = createInterface({ input, output: this.outputProxy, terminal: Boolean(input.isTTY) })
  }

  async readCommand() {
    this.awaitingCommand = true
    try {
      return await this.rl.question(this.promptText)
    } finally {
      this.awaitingCommand = false
    }
  }

  async readSecret(label) {
    if (!this.input.isTTY) {
      throw new Error('Use CODEXAPP_WATCHDOG_PASSWORD when stdin is not interactive.')
    }
    this.secretMode = true
    this.output.write(label)
    try {
      return await this.rl.question('')
    } finally {
      this.secretMode = false
      this.output.write('\n')
      for (const event of this.pendingEvents.splice(0)) this.printEvent(event)
    }
  }

  print(message = '') {
    this.output.write(`${message}\n`)
  }

  printEvent(message) {
    if (this.secretMode) {
      this.pendingEvents.push(message)
      return
    }
    if (this.awaitingCommand && this.output.isTTY) {
      const currentLine = this.rl.line
      clearLine(this.output, 0)
      cursorTo(this.output, 0)
      this.output.write(`${message}\n${this.promptText}${currentLine}`)
      return
    }
    this.print(message)
  }

  close() {
    this.rl.close()
  }
}
