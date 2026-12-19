export type AliKind = 'product' | 'store' | 'listing';
export type AliListingSource = 'search' | 'category' | 'store';

export function safeUrl(input: string | URL | undefined): URL | null {
  try {
    const u=new URL(String(input));
    return u.protocol==='https:' && ['aliexpress.ru','www.aliexpress.ru'].includes(u.hostname) && !u.username && !u.password && !u.port ? u : null;
  } catch { return null; }
}
export const isAliUrl = (u: string | URL | undefined): boolean => !!safeUrl(u);
export function aliKind(input: string | URL | undefined): AliKind | null {
  const u=safeUrl(input); if(!u)return null;
  if(/^\/item\/(?:1_)?\d{6,20}\.html\/?$/.test(u.pathname))return 'product';
  if(/^\/store\/\d{3,20}\/?$/.test(u.pathname))return 'store';
  if(aliListingSource(u))return 'listing';
  return null;
}
/** Public catalog routes. SEO filters contain "=" and percent-encoded words.
 * Recognize the route rather than guessing from the page title or the presence of links. */
export function aliListingSource(input:string|URL|undefined):AliListingSource|null{
  const u=safeUrl(input);if(!u||u.pathname.length>2048)return null;
  const path=u.pathname;
  if(/^\/store\/\d{3,20}\/?$/.test(path))return 'store';
  if(/^\/(?:wholesale|w\/wholesale-[\w%-]+\.html)\/?$/.test(path))return 'search';
  if(!/^\/category\/[\w-]+(?:\/[\w.~%+=,-]+)*\/?$/.test(path))return null;
  try{
    // Reject malformed escapes, control characters and encoded path delimiters.
    if(path.split('/').some(s=>/[\/\\\u0000-\u001f\u007f]/.test(decodeURIComponent(s))))return null;
  }catch{return null;}
  return 'category';
}
export function aliProductId(input: string | URL | undefined): string | null {
  const u=safeUrl(input);return u?.pathname.match(/^\/item\/((?:1_)?\d{6,20})\.html\/?$/)?.[1]??null;
}
export function aliStoreId(input: string | URL | undefined): string | null {
  const u=safeUrl(input);return u?.pathname.match(/^\/store\/(\d{3,20})\/?$/)?.[1]??null;
}
