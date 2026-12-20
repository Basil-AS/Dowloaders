import { describe, expect, it } from 'vitest';
import { authorizeContentMessageSender, parseContentMessage } from './content-message-boundary';
const run = { type: 'fas/run', action: 'download', opts: { format: 'md', lang: 'en', percent: 100, comments: true, maxDepth: 0, minScore: null, links: true, images: 'alt', code: true, quotes: true, concurrency: 4, delayMs: 0 }, template: '', metaHeader: true, fallback: true, theme: 'system' };
describe('content-script message boundary', () => {
  it('rejects unknown messages, malformed command payloads and abusive limits', () => {
    expect(parseContentMessage({ type: 'fas/arbitrary' })).toBeNull();
    expect(parseContentMessage({ type: 'fas/ali-read', includeListing: 'yes' })).toBeNull();
    expect(parseContentMessage({ ...run, opts: { ...run.opts, concurrency: 1000 } })).toBeNull();
    expect(parseContentMessage({ type: 'fas/cancel-run', runId: '' })).toBeNull();
  });
  it('accepts known read/control messages and valid export commands', () => {
    expect(parseContentMessage({ type: 'fas/ping' })).not.toBeNull();
    expect(parseContentMessage({type:'fas/quick-commerce',kind:'listing',lang:'ru'})).not.toBeNull();
    expect(parseContentMessage({type:'fas/quick-commerce',kind:'all',lang:'ru'})).toBeNull();
    expect(parseContentMessage({ type: 'fas/ozon-rendered-read', url: 'https://www.ozon.ru/product/1' })).not.toBeNull();
    expect(parseContentMessage({ type: 'fas/uae-fetch', market: 'amazon', url: 'https://www.amazon.ae/dp/B0C1234XYZ/' })).not.toBeNull();
    expect(parseContentMessage({ type: 'fas/uae-fetch', market: 'unknown', url: 'https://example.test/item' })).toBeNull();
    expect(parseContentMessage(run)).not.toBeNull();
  });
  it('requires the extension sender identity', () => {
    expect(authorizeContentMessageSender({ id: 'extension-id' }, 'extension-id')).toBe(true);
    expect(authorizeContentMessageSender({ id: 'site-id' }, 'extension-id')).toBe(false);
    expect(authorizeContentMessageSender({}, 'extension-id')).toBe(false);
  });
});

