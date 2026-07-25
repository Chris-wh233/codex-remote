import { describe, expect, it } from 'vitest'
import { parseCloudflaredUrl, resolveTunnelStartOptions } from './tunnel'

describe('Cloudflare tunnel parsing', () => {
  it('ignores Cloudflare API endpoints when looking for quick tunnel URLs', () => {
    expect(parseCloudflaredUrl('POST https://api.trycloudflare.com/tunnel')).toBeNull()
  })

  it('returns the generated quick tunnel URL from cloudflared output', () => {
    expect(parseCloudflaredUrl([
      'Requesting new quick Tunnel on trycloudflare.com...',
      'Your quick Tunnel has been created!',
      'https://packard-limitations-not-effect.trycloudflare.com',
    ].join('\n'))).toBe('https://packard-limitations-not-effect.trycloudflare.com')
  })
})

describe('tunnel startup options', () => {
  it('requires tunnel startup when --tunnel is explicitly requested', () => {
    expect(resolveTunnelStartOptions(['--tunnel'], true, false)).toEqual({
      tunnel: true,
      tunnelRequired: true,
    })
  })

  it('does not require tunnel startup for automatic Tailscale-triggered tunnels', () => {
    expect(resolveTunnelStartOptions([], true, true)).toEqual({
      tunnel: true,
      tunnelRequired: false,
    })
  })

  it('disables tunnel startup when --no-tunnel is explicitly requested', () => {
    expect(resolveTunnelStartOptions(['--no-tunnel'], false, true)).toEqual({
      tunnel: false,
      tunnelRequired: false,
    })
  })
})
