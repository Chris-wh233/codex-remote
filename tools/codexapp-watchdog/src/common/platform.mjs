const platformModule = process.platform === 'win32'
  ? await import('../windows/process.mjs')
  : await import('../linux/process.mjs')

export const platform = platformModule
