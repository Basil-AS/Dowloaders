import { describe, expect, it } from 'vitest';
import { TtlCache } from './cache';

describe('bounded resume cache', () => {
  it('evicts the least recently used entry rather than the most recently read', () => {
    const cache = new TtlCache(10000, () => 1, 2);
    cache.set('a', 'A');
    cache.set('b', 'B');
    expect(cache.get('a')).toBe('A');
    cache.set('c', 'C');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('A');
    expect(cache.get('c')).toBe('C');
  });
  it('expires stale entries and bounds a burst of writes', () => {
    let now = 0;
    const cache = new TtlCache(100, () => now, 32);
    for (let i = 0; i < 1000; i++) cache.set('page:'+i, i);
    expect(cache.get('page:0')).toBeUndefined();
    expect(cache.get('page:999')).toBe(999);
    now = 101;
    expect(cache.get('page:999')).toBeUndefined();
    cache.set('new', 1);
    expect(cache.get('new')).toBe(1);
  });
  it('removes scope-specific keys without affecting other topics', () => {
    const cache = new TtlCache();
    cache.set('topic/1', 1);
    cache.set('topic/2', 2);
    cache.set('other/1', 3);
    cache.deletePrefix('topic/');
    expect(cache.get('topic/1')).toBeUndefined();
    expect(cache.get('topic/2')).toBeUndefined();
    expect(cache.get('other/1')).toBe(3);
  });
  it('rejects invalid limits', () => {
    expect(() => new TtlCache(100, Date.now, 0)).toThrow(RangeError);
  });
});
