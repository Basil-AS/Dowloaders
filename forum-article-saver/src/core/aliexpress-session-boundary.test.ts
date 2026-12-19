import { describe, expect, it } from 'vitest';
import { parseAliSessionMessage } from './aliexpress-session-boundary';

describe('AliExpress session message boundary', () => {
  it('rejects unknown types and malformed control fields', () => {
    expect(parseAliSessionMessage({ type: 'fas/ali-delete-all' })).toBeNull();
    expect(parseAliSessionMessage({ type: 'fas/ali-stop', sessionId: '' })).toBeNull();
    expect(parseAliSessionMessage({ type: 'fas/ali-start', tabId: -1 })).toBeNull();
    expect(parseAliSessionMessage({ type: 'fas/ali-start', mobileMode: 'anything' })).toBeNull();
  });
  it('bounds observed payload collections and keeps valid commands', () => {
    expect(parseAliSessionMessage({ type: 'fas/ali-start', replace: false, includeListing: true, mobileMode: 'guided' })).not.toBeNull();
    expect(parseAliSessionMessage({ type: 'fas/ali-wake', sessionId: 'run-1' })).not.toBeNull();
    expect(parseAliSessionMessage({ type: 'fas/ali-observed', sessionId: 'run-1', capture: { kind: 'product', pageKey: 'https://aliexpress.ru/item/1', products: [], sellers: [] } })).not.toBeNull();
    expect(parseAliSessionMessage({ type: 'fas/ali-observed', sessionId: 'run-1', capture: { kind: 'product', pageKey: 'x', products: [], sellers: new Array(101) } })).toBeNull();
  });
});
