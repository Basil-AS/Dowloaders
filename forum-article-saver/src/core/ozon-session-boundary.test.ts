import { describe, expect, it } from 'vitest';
import { parseOzonSessionMessage } from './ozon-session-boundary';

describe('Ozon session message boundary', () => {
  it('rejects unknown and malformed status/candidate messages', () => {
    expect(parseOzonSessionMessage({ type: 'fas/ozon-delete' })).toBeNull();
    expect(parseOzonSessionMessage({ type: 'fas/ozon-listing-scan-status', sessionId: 's', sourceUrl: 'https://ozon.ru/search', foundResults: 1, hasCandidates: true, candidateCount: 1 })).toBeNull();
    expect(parseOzonSessionMessage({ type: 'fas/ozon-listing-candidates', sessionId: 's', sourceUrl: 'https://ozon.ru/search', candidates: [{ sku: '1', url: 'https://ozon.ru/product/1', position: -1 }] })).toBeNull();
    expect(parseOzonSessionMessage({ type: 'fas/ozon-start', tabId: -1 })).toBeNull();
  });
  it('accepts valid status, candidates and control messages within bounds', () => {
    expect(parseOzonSessionMessage({ type: 'fas/ozon-start', tabId: 1, enabled: true, mobileMode: 'guided' })).not.toBeNull();
    expect(parseOzonSessionMessage({ type: 'fas/ozon-listing-scan-status', sessionId: 's', sourceUrl: 'https://ozon.ru/search', foundResults: true, hasCandidates: true, candidateCount: 9 })).not.toBeNull();
    expect(parseOzonSessionMessage({ type: 'fas/ozon-listing-candidates', sessionId: 's', sourceUrl: 'https://ozon.ru/search', candidates: [{ sku: '1', url: 'https://ozon.ru/product/1', position: 0 }] })).not.toBeNull();
    expect(parseOzonSessionMessage({ type: 'fas/ozon-stop', sessionId: 's' })).not.toBeNull();
  });
});
