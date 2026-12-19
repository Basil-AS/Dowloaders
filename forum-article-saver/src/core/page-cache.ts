import type { CacheStats } from './types';

/** An extension-local page snapshot, never the entire site response/session state. */
export interface PageMeta {
  scope: string;
  page: number;
  title: string;
  fetchedAt: number;
  ids: string[];
  bytes: number;
}
export interface PageSnapshot extends PageMeta { html: string }
export interface PageCache {
  list(scope: string): Promise<PageMeta[]>;
  read(scope: string, page: number): Promise<PageSnapshot | null>;
  write(page: PageSnapshot): Promise<boolean>;
  clear(scope: string): Promise<void>;
}
export type PageCacheRequest =
  | { type: 'fas/page-cache-list'; scope?: string }
  | { type: 'fas/page-cache-read'; scope: string; page: number }
  | { type: 'fas/page-cache-write'; snapshot: PageSnapshot }
  | { type: 'fas/page-cache-clear'; scope?: string };
export interface PageCacheSender { url?: string; frameId?: number; incognito?: boolean; tab?: { id?: number; incognito?: boolean } }
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
/** Validate untrusted extension messages before they reach the persistent cache. */
export function parsePageCacheRequest(raw: unknown): PageCacheRequest | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;
  const validScope = (s: unknown) => typeof s === 'string' && s.length > 0 && s.length <= 512;
  switch (raw.type) {
    case 'fas/page-cache-list': case 'fas/page-cache-clear':
      return (raw.scope === undefined || validScope(raw.scope)) ? raw as PageCacheRequest : null;
    case 'fas/page-cache-read':
      return validScope(raw.scope) && Number.isSafeInteger(raw.page) && (raw.page as number) >= 0 ? raw as PageCacheRequest : null;
    case 'fas/page-cache-write': {
      const p = raw.snapshot;
      if (!isRecord(p) || !validScope(p.scope) || !Number.isSafeInteger(p.page) || (p.page as number) < 0 ||
          typeof p.title !== 'string' || p.title.length > 500 || !Number.isFinite(p.fetchedAt) ||
          typeof p.html !== 'string' || p.html.length > PAGE_MAX_BYTES || !Array.isArray(p.ids) ||
          p.ids.length < 1 || p.ids.length > 500 || p.ids.some(id => typeof id !== 'string' || !/^\d+$/.test(id)) ||
          !Number.isSafeInteger(p.bytes) || (p.bytes as number) < 0) return null;
      return raw as PageCacheRequest;
    }
    default: return null;
  }
}
/** Only the extension UI or a top-level 4PDA page may inspect or modify its scoped cache. */
export function authorizePageCacheSender(message: PageCacheRequest, sender: PageCacheSender, extensionRoot: string): boolean {
  if (sender.incognito === true || sender.tab?.incognito === true) return false;
  const own = !!sender.url?.startsWith(extensionRoot);
  if (own) return true;
  if (sender.frameId !== 0 || !Number.isSafeInteger(sender.tab?.id) || !sender.url || !/^https?:\/\//i.test(sender.url)) return false;
  try { return !!(message.type === 'fas/page-cache-write'
    ? scopeMatchesUrl(message.snapshot.scope, new URL(sender.url))
    : message.scope && scopeMatchesUrl(message.scope, new URL(sender.url))); }
  catch { return false; }
}
export const PAGE_CACHE_LIMIT = 256 * 1024 * 1024;
export const PAGE_MAX_BYTES = 2 * 1024 * 1024;
export const pageKey = (scope: string, page: number) => scope + '|' + page;
export function forumScope(url: URL, perPage: number): string | null {
  const topic = url.searchParams.get('showtopic');
  if (url.protocol !== 'https:' || !/(^|\.)4pda\.(to|ru)$/.test(url.hostname) || !/^\d+$/.test(topic ?? '') ||
      !Number.isSafeInteger(perPage) || perPage < 1 || perPage > 200) return null;
  return url.origin + '|' + topic + '|' + perPage;
}
export function scopeMatchesUrl(scope: string, url: URL): boolean {
  const [origin, topic, perPage, ...rest] = scope.split('|');
  return !rest.length && scope === forumScope(url, Number(perPage)) && origin === url.origin && topic === url.searchParams.get('showtopic');
}
export interface CachedTopic {
  scope: string;
  title: string;
  url: string;
  pages: number;
  bytes: number;
  updated: number;
}
export function summarizePages(rows: PageMeta[]): CachedTopic[] {
  const topics = new Map<string, CachedTopic>();
  for (const row of rows) {
    const [origin, id] = row.scope.split('|');
    const t = topics.get(row.scope) ?? { scope: row.scope, title: row.title, url: origin + '/forum/index.php?showtopic=' + id, pages: 0, bytes: 0, updated: 0 };
    t.pages++; t.bytes += row.bytes;
    if (row.fetchedAt >= t.updated) { t.updated = row.fetchedAt; t.title = row.title; }
    topics.set(row.scope, t);
  }
  return [...topics.values()].sort((a,b) => b.updated-a.updated);
}
export function cacheStatsLabel(stats: CacheStats, ru: boolean): string {
  return ru ? 'Из кэша: '+stats.reused+' · Загружено: '+stats.downloaded : 'Cached: '+stats.reused+' · Downloaded: '+stats.downloaded;
}
