import type { ResumeCache } from './types';

/**
 * Small bounded in-memory LRU used only for resumable exports inside a tab.
 * Persistent 4PDA snapshots live separately in IndexedDB.
 *
 * A long-running forum export must not retain an unlimited number of parsed
 * pages in the content script. Read hits refresh recency and expired entries
 * are evicted opportunistically on insertion.
 */
export class TtlCache implements ResumeCache {
  private m = new Map<string, { t: number; v: unknown }>();
  constructor(
    private ttlMs = 30 * 60_000,
    private now: () => number = Date.now,
    private maxEntries = 128,
  ) {
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new RangeError('maxEntries must be a positive integer');
  }

  get<T>(key: string): T | undefined {
    const e = this.m.get(key);
    if (!e) return undefined;
    if (this.now() - e.t > this.ttlMs) {
      this.m.delete(key);
      return undefined;
    }
    this.m.delete(key);
    this.m.set(key, e);
    return e.v as T;
  }
  has(key: string): boolean {
    return this.get(key) !== undefined;
  }
  set(key: string, value: unknown): void {
    const now = this.now();
    // Updating an existing key must not increase cache size.
    this.m.delete(key);
    for (const [k, e] of this.m) {
      if (now - e.t > this.ttlMs) this.m.delete(k);
    }
    this.m.set(key, { t: now, v: value });
    while (this.m.size > this.maxEntries) {
      const oldest = this.m.keys().next().value;
      if (oldest === undefined) break;
      this.m.delete(oldest);
    }
  }
  delete(key: string): void {
    this.m.delete(key);
  }
  deletePrefix(prefix: string): void {
    for (const k of this.m.keys()) if (k.startsWith(prefix)) this.m.delete(k);
  }
}
