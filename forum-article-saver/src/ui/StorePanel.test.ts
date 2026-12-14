import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { StorePanel } from './StorePanel';

describe('store popup', () => {
  it('only opens the chosen package after a click', async () => {
    const node = document.createElement('div');
    const onOpen = vi.fn(async (_query: string) => {});
    const target = { store: 'play' as const, id: 'org.example.app', name: 'Google Play', url: 'https://example.org/?other=1' };
    render(h(StorePanel, { target, ru: true, onOpen }), node);
    expect(node.textContent).toContain('org.example.app');
    const button = node.querySelector('button')!;
    expect(button.textContent).toContain('Скачать APK / APKS');
    expect(onOpen).not.toHaveBeenCalled();
    await act(async () => { button.click(); });
    expect(onOpen.mock.calls).toEqual([['store=play&id=org.example.app']]);
    render(null, node);
  });

  it('offers only APK for AppGallery and recovers from tab errors', async () => {
    const node = document.createElement('div');
    const onOpen = vi.fn(async () => {}).mockRejectedValueOnce(new Error('private data'));
    render(h(StorePanel, { target: { store: 'gallery', id: 'C12345', name: 'AppGallery' }, ru: false, onOpen }), node);
    const button = node.querySelector('button')!;
    expect(button.textContent).toBe('Download APK');
    await act(async () => { button.click(); });
    expect(node.querySelector('[role=alert]')?.textContent).toBe('Could not open the download tab.');
    expect(button.disabled).toBe(false);
    await act(async () => { button.click(); });
    expect(node.querySelector('[role=alert]')).toBeNull();
    render(null, node);
  });
});
