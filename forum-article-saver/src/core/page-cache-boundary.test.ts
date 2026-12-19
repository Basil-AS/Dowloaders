import { describe, expect, it } from 'vitest';
import { authorizePageCacheSender, parsePageCacheRequest } from './page-cache';

const root = 'moz-extension://test/';
const scope = 'https://4pda.to|12345|20';
const sender = { url: 'https://4pda.to/forum/index.php?showtopic=12345', frameId: 0, tab: { id: 8 } };

describe('page cache message boundary', () => {
  it('rejects unknown messages, malformed ranges and oversized snapshots', () => {
    expect(parsePageCacheRequest({ type: 'fas/page-cache-drop' })).toBeNull();
    expect(parsePageCacheRequest({ type: 'fas/page-cache-read', scope, page: -1 })).toBeNull();
    expect(parsePageCacheRequest({ type: 'fas/page-cache-write', snapshot: { scope, page: 0, title: '', fetchedAt: NaN, html: '', ids: [], bytes: -1 } })).toBeNull();
  });
  it('accepts a bounded valid read and snapshot', () => {
    expect(parsePageCacheRequest({ type: 'fas/page-cache-read', scope, page: 0 })).not.toBeNull();
    expect(parsePageCacheRequest({ type: 'fas/page-cache-write', snapshot: { scope, page: 0, title: 'Topic', fetchedAt: 1, html: '<p>x</p>', ids: ['1'], bytes: 8 } })).not.toBeNull();
  });
  it('binds page senders to the top level topic and permits internal extension pages', () => {
    const request = parsePageCacheRequest({ type: 'fas/page-cache-read', scope, page: 0 })!;
    expect(authorizePageCacheSender(request, sender, root)).toBe(true);
    expect(authorizePageCacheSender(request, { ...sender, frameId: 2 }, root)).toBe(false);
    expect(authorizePageCacheSender(request, { ...sender, url: 'https://example.org/' }, root)).toBe(false);
    expect(authorizePageCacheSender(request, { ...sender, incognito: true }, root)).toBe(false);
    expect(authorizePageCacheSender(request, { ...sender, tab: { ...sender.tab, incognito: true } }, root)).toBe(false);
    expect(authorizePageCacheSender(request, { url: root + 'popup.html', incognito: true }, root)).toBe(false);
    expect(authorizePageCacheSender(request, { url: root + 'popup.html' }, root)).toBe(true);
  });
});
