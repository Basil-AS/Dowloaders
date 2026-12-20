import { describe, expect, it } from 'vitest';
import { parseFastListingMessage } from './fast-listing-session-boundary';
describe('fast-listing message boundary', () => {
  it('rejects unknown markets/types and malformed observations', () => {
    expect(parseFastListingMessage({ type: 'fas/fast-start', market: 'unknown' })).toBeNull();
    expect(parseFastListingMessage({ type: 'fas/fast-delete', market: 'ozon' })).toBeNull();
    expect(parseFastListingMessage({ type: 'fas/fast-observed', market: 'ozon', sessionId: 's', generation: -1, scopeHash: 'h', rows: [] })).toBeNull();
    expect(parseFastListingMessage({ type: 'fas/fast-observed', market: 'ozon', sessionId: 's', generation: 1, scopeHash: 'h', rows: new Array(1000).fill({}) })).toBeNull();
  });
  it('accepts known controls and bounded generation-fenced observations', () => {
    expect(parseFastListingMessage({ type: 'fas/fast-start', market: 'ozon', tabId: 3, replace: false })).not.toBeNull();
    expect(parseFastListingMessage({ type: 'fas/fast-observed', market: 'ozon', sessionId: 's', generation: 1, scopeHash: 'h', rows: [] })).not.toBeNull();
    expect(parseFastListingMessage({ type: 'fas/fast-source-changed', market: 'ozon', sessionId: 's', generation: 1, scopeHash: 'h' })).not.toBeNull();
    expect(parseFastListingMessage({ type: 'fas/fast-source-changed', market: 'ozon', sessionId: 's', generation: 1 })).toBeNull();
  });
});

