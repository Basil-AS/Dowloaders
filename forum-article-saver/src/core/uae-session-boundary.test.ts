import { describe, expect, it } from 'vitest';
import { parseUaeSessionMessage } from './uae-session-boundary';
const product = { source: 'listing', url: 'https://www.noon.com/uae-en/p/1', name: 'Item', sku: '1' };
describe('retail session message boundary', () => {
  it('rejects unknown markets, malformed commands and unbounded candidate batches', () => {
    expect(parseUaeSessionMessage({ type: 'fas/uae-start', market: 'unknown' })).toBeNull();
    expect(parseUaeSessionMessage({ type: 'fas/uae-stop', market: 'lavka', sessionId: '' })).toBeNull();
    expect(parseUaeSessionMessage({ type: 'fas/uae-start', market: 'lavka', mode: 'unsupported' })).toBeNull();
    expect(parseUaeSessionMessage({ type: 'fas/uae-candidates', market: 'noon', sessionId: 's', sourceUrl: product.url, candidates: new Array(201).fill(product) })).toBeNull();
  });
  it('accepts supported starts and well-formed observations', () => {
    expect(parseUaeSessionMessage({ type: 'fas/uae-start', market: 'lavka', mode: 'manual', tabId: 1, replace: false })).not.toBeNull();
    expect(parseUaeSessionMessage({ type: 'fas/uae-candidates', market: 'noon', sessionId: 's', sourceUrl: product.url, candidates: [product] })).not.toBeNull();
    expect(parseUaeSessionMessage({ type: 'fas/uae-visited', market: 'lavka', sessionId: 's', product: { ...product, url: 'https://lavka.yandex.ru/store/1/product/2', source: 'product' } })).not.toBeNull();
  });
});
