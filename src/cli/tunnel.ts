export type TunnelStartOptions = {
  tunnel: boolean
  tunnelRequired: boolean
}

export function isExplicitTunnelFlag(arg: string): boolean {
  return (
    arg === '--tunnel'
    || arg === '--no-tunnel'
    || arg.startsWith('--tunnel=')
    || arg.startsWith('--no-tunnel=')
  )
}

export function resolveTunnelStartOptions(rawArgv: string[], requestedTunnel: boolean, detectedTailscale: boolean): TunnelStartOptions {
  const tunnelFlagExplicit = rawArgv.some(isExplicitTunnelFlag)
  const tunnel = tunnelFlagExplicit ? requestedTunnel : detectedTailscale
  return {
    tunnel,
    tunnelRequired: tunnelFlagExplicit && requestedTunnel,
  }
}

export function parseCloudflaredUrl(chunk: string): string | null {
  const urlMatch = chunk.match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com\b/g)
  if (!urlMatch || urlMatch.length === 0) {
    return null
  }

  for (const candidate of urlMatch.slice().reverse()) {
    try {
      const parsed = new URL(candidate)
      if (parsed.hostname.toLowerCase() !== 'api.trycloudflare.com') {
        return candidate
      }
    } catch {
      // Ignore malformed log fragments and keep scanning later matches.
    }
  }

  return null
}
