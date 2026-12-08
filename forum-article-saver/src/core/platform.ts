/** Minimal platform hints; do not request the invasive browser.tabs permission. */
export function isAndroidBrowser(userAgent: string): boolean {
  return /\bAndroid\b/i.test(userAgent);
}
export function isFirefoxAndroid(userAgent: string): boolean {
  return isAndroidBrowser(userAgent) && /\b(?:Firefox|Fenix|Focus)\b/i.test(userAgent);
}

/** The OS is authoritative, even with Request Desktop Site/custom UA. */
export function detectAndroidRuntime(getInfo:()=>Promise<{os:string}>,ua:string):Promise<boolean>{
  return Promise.resolve().then(getInfo).then(info=>info?.os?info.os==='android':isFirefoxAndroid(ua),()=>isFirefoxAndroid(ua));
}
