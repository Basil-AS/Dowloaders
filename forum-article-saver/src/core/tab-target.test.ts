import { describe, expect, it, vi } from 'vitest';
import { resolveActiveWebTabId, uniqueWebTabId, webTabId } from './tab-target';

describe('active web tab selection', () => {
  it('accepts regular HTTPS/HTTP tabs, including a pending URL', () => {
    expect(webTabId({ id: 42, url: 'https://habr.com/ru/articles/123/' })).toBe(42);
    expect(webTabId({ id: 7, pendingUrl: 'http://localhost:3000/' })).toBe(7);
  });
  it('rejects internal pages and extension popups before injecting', () => {
    for (const url of ['about:blank', 'orion://settings', 'chrome://extensions', 'chrome-extension://abc/popup.html', 'moz-extension://abc/popup.html', 'file:///tmp/a.html']) {
      expect(webTabId({ id: 1, url })).toBeUndefined();
    }
    expect(webTabId({ id: 1 })).toBeUndefined();
    expect(webTabId({ id: -1, url: 'https://example.com' })).toBeUndefined();
  });
  it('uses a cross-window fallback only if the web candidate is unambiguous', () => {
    expect(uniqueWebTabId([{ id: 1, url: 'chrome-extension://id/popup.html' }, { id: 2, url: 'https://4pda.to' }])).toBe(2);
    expect(uniqueWebTabId([{ id: 2, url: 'https://4pda.to' }, { id: 3, url: 'https://habr.com' }])).toBeUndefined();
    expect(uniqueWebTabId([])).toBeUndefined();
  });
  it('falls back from an Orion popup tab to the last focused web window', async () => {
    const query = vi.fn(async (f: { currentWindow?: boolean; lastFocusedWindow?: boolean }) =>
      f.currentWindow ? [{ id: 90, url: 'chrome-extension://id/popup.html' }] :
      f.lastFocusedWindow ? [{ id: 12, url: 'https://habr.com/ru/articles/999/' }] : []
    );
    expect(await resolveActiveWebTabId(query)).toBe(12);
    expect(query).toHaveBeenCalledTimes(2);
  });
  it('does not select an arbitrary tab when several active web windows match', async () => {
    const query = vi.fn(async (f: { currentWindow?: boolean; lastFocusedWindow?: boolean }) =>
      f.currentWindow || f.lastFocusedWindow ? [{ id: 90, url: 'orion://settings' }] :
      [{ id: 1, url: 'https://habr.com' }, { id: 2, url: 'https://4pda.to' }]
    );
    expect(await resolveActiveWebTabId(query)).toBeUndefined();
  });
  it('recovers the last user-activated web tab after the Android popup becomes the active tab', async () => {
    const query = vi.fn(async () => [{ id: 99, url: 'moz-extension://self/popup.html' }]);
    const recent = vi.fn(async () => ({ id: 12, url: 'https://4pda.to/forum/index.php?showtopic=7' }));
    expect(await resolveActiveWebTabId(query, recent)).toBe(12);
    expect(recent).toHaveBeenCalledOnce();
  });
  it('accepts a specifically remembered Android tab whose URL is hidden without tabs permission', async () => {
    const query = async () => [{ id: 99, url: 'moz-extension://self/popup.html' }];
    expect(await resolveActiveWebTabId(query, async () => ({ id: 7 }))).toBe(7);
  });
  it('rejects a remembered extension/options tab and never overrides a real active web tab', async () => {
    const query = async () => [{ id: 99, url: 'moz-extension://self/popup.html' }];
    expect(await resolveActiveWebTabId(query, async () => ({ id: 99, url: 'moz-extension://self/options.html' }))).toBeUndefined();
    const recent = vi.fn(async () => ({ id: 7, url: 'https://old.example/' }));
    expect(await resolveActiveWebTabId(async () => [{id:2,url:'https://new.example/'}], recent)).toBe(2);
    expect(recent).not.toHaveBeenCalled();
  });

});

it('validates an unlabelled Android active tab via the existing content permission',async()=>{
  const query=async()=>[{id:77}];
  expect(await resolveActiveWebTabId(query,undefined,async id=>id===77)).toBe(77);
  expect(await resolveActiveWebTabId(query,undefined,async()=>false)).toBeUndefined();
});
