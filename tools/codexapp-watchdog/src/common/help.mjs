export const GENERAL_HELP = `Commands:
  help [command]      Show all commands or detailed help
  start               Start codexapp and monitoring
  stop                Stop codexapp and monitoring
  restart             Restart codexapp now
  status              Show current state
  url                 Show the current tunnel URL
  check               Run one health check now
  interval [minutes]  Show or change the check interval
  password            Cache a password for this process
  clear-password      Clear the cached password
  set <name> <value>  Change a setting; run help set for names
  github-test         Check GitHub CLI access and repository settings
  publish             Publish the current URL now
  config              Show non-secret settings
  quit                 Stop codexapp and exit

Monitoring is silent while healthy. Background notices preserve the prompt.`

export const CLI_HELP = `Usage:
  node watchdog.mjs [options]

Options:
  --start                   Start immediately
  --port <number>           CodexApp port (1-65535)
  --interval <minutes>      Check interval (1-1440)
  --tunnel | --no-tunnel    Enable or disable quick tunnel mode
  --npx <path>              Override the npx command
  --gh <path>               Override the GitHub CLI command
  --github-repo <owner/repo>
  --github-branch <branch>
  --github-file <path>
  --config <path>           Override the config file
  -h, --help                Show this help

To start without a password prompt, CODEXAPP_WATCHDOG_PASSWORD is read once and removed
from this process environment. The password is never written to config.`

const DETAILS = {
  set: `set names:
  port <1-65535>             Requires stopped state
  tunnel <on|off>            Requires stopped state
  npx <command-or-path>      Requires stopped state
  gh <command-or-path>
  github-repo <owner/repo>
  github-branch <branch>
  github-file <relative-path>`,
  interval: 'interval [1-1440]\nChanges the interval immediately and persists it.',
  password: 'password\nReads a hidden password and keeps it only in process memory.',
  check: 'check\nRuns one explicit local and tunnel probe and prints its result.',
  publish: 'publish\nWrites the current verified tunnel URL to the configured GitHub file.',
}

export function commandHelp(command) {
  return DETAILS[String(command ?? '').toLowerCase()] ?? GENERAL_HELP
}
