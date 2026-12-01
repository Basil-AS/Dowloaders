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
