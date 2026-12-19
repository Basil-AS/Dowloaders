import { describe, expect, it } from 'vitest';
import { authorizePriceWatchSender, parsePriceWatchMessage } from './price-watch-boundary';

const root = 'moz-extension://test/';
describe('price-watch RPC boundary', () => {
  it('rejects unknown actions and malformed arguments', () => {
    expect(parsePriceWatchMessage({ type: 'price-watch', action: 'clear-all' })).toBeNull();
    expect(parsePriceWatchMessage({ type: 'price-watch', action: 'check-now', id: 2 })).toBeNull();
    expect(parsePriceWatchMessage({ type: 'price-watch', action: 'default-interval', minutes: '1' })).toBeNull();
    expect(parsePriceWatchMessage({ type: 'price-watch', action: 'notify', id: 'ozon:1', enabled: 1 })).toBeNull();
    expect(parsePriceWatchMessage({ type: 'price-watch', action: 'add', product: { url: 'https://ozon.ru/product/1' } })).toBeNull();
  });
  it('accepts supported commands and bounds user supplied product fields', () => {
    expect(parsePriceWatchMessage({ type: 'price-watch', action: 'default-interval', minutes: 660 })).not.toBeNull();
    expect(parsePriceWatchMessage({ type: 'price-watch', action: 'item-interval', id: 'ozon:1', minutes: null })).not.toBeNull();
    expect(parsePriceWatchMessage({ type: 'price-watch', action: 'customs-rate', refresh: true })).not.toBeNull();
    expect(parsePriceWatchMessage({ type: 'price-watch', action: 'add', product: { url: 'https://ozon.ru/product/1', title: 'Item' } })).not.toBeNull();
    expect(parsePriceWatchMessage({ type: 'price-watch', action: 'customs-preview', product: { url: 'x'.repeat(2049), title: 'x' } })).toBeNull();
  });
  it('allows only extension UI messages', () => {
    expect(authorizePriceWatchSender({ url: root + 'options.html' }, root)).toBe(true);
    expect(authorizePriceWatchSender({ url: 'https://ozon.ru/' }, root)).toBe(false);
    expect(authorizePriceWatchSender({}, root)).toBe(false);
  });
});
