import { describe, expect, it } from 'vitest';
import { parseWbSessionMessage } from './wildberries-session-boundary';
describe('Wildberries session message boundary', () => {
  it('rejects unknown and malformed control or capture payloads', () => {
    expect(parseWbSessionMessage({ type: 'fas/wb-delete' })).toBeNull();
    expect(parseWbSessionMessage({ type: 'fas/wb-stop', sessionId: '' })).toBeNull();
    expect(parseWbSessionMessage({ type: 'fas/wb-start', includeListing: 'yes' })).toBeNull();
    expect(parseWbSessionMessage({ type: 'fas/wb-observed', sessionId: 's', capture: { kind: 'product', pageKey: 'x', products: new Array(501), sellers: [] } })).toBeNull();
  });
  it('accepts supported control and observation envelopes', () => {
    expect(parseWbSessionMessage({ type: 'fas/wb-start', includeListing: true, mobileMode: 'guided' })).not.toBeNull();
    expect(parseWbSessionMessage({ type: 'fas/wb-stop', sessionId: 's' })).not.toBeNull();
    expect(parseWbSessionMessage({ type: 'fas/wb-observed', sessionId: 's', capture: { kind: 'product', pageKey: 'https://www.wildberries.ru/catalog/1/detail.aspx', products: [], sellers: [] } })).not.toBeNull();
  });
});
