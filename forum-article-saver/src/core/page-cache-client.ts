import { browser } from 'wxt/browser';
import type { PageCache, PageCacheRequest, PageMeta, PageSnapshot } from './page-cache';
export async function cacheRequest<T>(message:PageCacheRequest): Promise<T> {
  const r = await browser.runtime.sendMessage(message) as {ok?:boolean; value?:T; error?:string}|undefined;
  if (!r?.ok) throw new Error(r?.error ?? 'Page cache unavailable');
  return r.value as T;
}
export const pageCache:PageCache = {
  list: scope => cacheRequest<PageMeta[]>({type:'fas/page-cache-list',scope}),
  read: (scope,page) => cacheRequest<PageSnapshot|null>({type:'fas/page-cache-read',scope,page}),
  write: snapshot => cacheRequest<boolean>({type:'fas/page-cache-write',snapshot}),
  clear: scope => cacheRequest<void>({type:'fas/page-cache-clear',scope}),
};
