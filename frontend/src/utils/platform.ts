/**
 * Detects whether the active browser runs on an Apple platform so keyboard
 * shortcut badges display Cmd (⌘) on macOS and Ctrl on Windows/Linux.
 */
export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  const platform = nav.userAgentData?.platform || navigator.platform || navigator.userAgent || ''
  return /mac|iphone|ipad|ipod/i.test(platform)
}

export function formatShortcut(key: string): string {
  const upper = key.toUpperCase()
  return isMacPlatform() ? `⌘${upper}` : `Ctrl ${upper}`
}
