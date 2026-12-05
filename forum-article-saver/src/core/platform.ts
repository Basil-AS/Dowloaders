/** Minimal platform hints; do not request the invasive browser.tabs permission. */
export function isAndroidBrowser(userAgent: string): boolean {
  return /\\bAndroid\\b/i.test(userAgent);
}
export function isFirefoxAndroid(userAgent: string): boolean {
  return isAndroidBrowser(userAgent) && /\\b(?:Firefox|Fenix|Focus)\\b/i.test(userAgent);
}
