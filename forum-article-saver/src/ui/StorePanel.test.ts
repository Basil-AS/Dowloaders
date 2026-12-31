import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const downloadStorePackage = vi.fn();

vi.mock('../stores/store-clients', async importOriginal => {
  const actual = await importOriginal<typeof import('../stores/store-clients')>();
  return {
    ...actual,
    downloadStorePackage: (...args: unknown[]) => downloadStorePackage(...args),
  };
});

import { StorePanel } from './StorePanel';

describe('store popup', () => {
  beforeEach(() => {
    downloadStorePackage.mockReset();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-store-file');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  });

  it('downloads directly in the popup on click without opening a new tab', async () => {
    const node = document.createElement('div');
    const onOpen = vi.fn(async (_query: string) => {});
    const target = {
      store: 'play' as const,
      id: 'org.example.app',
      name: 'Google Play',
      url: 'https://example.org/?other=1',
    };
    downloadStorePackage.mockResolvedValueOnce({
      blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'application/octet-stream' }),
      filename: 'org.example.app-123-arm64.apk',
      apk: { packageName: 'org.example.app', versionCode: 123, parts: 1 },
    });

    render(h(StorePanel, { target, ru: true, onOpen }), node);
    expect(node.textContent).toContain('org.example.app');
    const button = node.querySelector('button.primary') as HTMLButtonElement;
    expect(button.textContent).toContain('Скачать APK / APKS');
    expect(node.querySelectorAll('a')).toHaveLength(1);
    expect(downloadStorePackage).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();

    await act(async () => {
      button.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    expect(downloadStorePackage).toHaveBeenCalledTimes(1);
    expect(downloadStorePackage.mock.calls[0]?.[0]).toBe('play');
    expect(downloadStorePackage.mock.calls[0]?.[1]).toBe('org.example.app');
    expect(onOpen).not.toHaveBeenCalled();
    const readyLink = node.querySelector('a[download]') as HTMLAnchorElement;
    expect(readyLink).not.toBeNull();
    expect(readyLink.getAttribute('download')).toBe('org.example.app-123-arm64.apk');
    expect(node.querySelector('.file-details')?.textContent).toContain('Имя пакета и версия проверены');
    render(null, node);
  });

  it.each([
    ['chrome', 'CRX', 'abcdefghijklmnopabcdefghijklmnop', 'crx'],
    ['firefox', 'XPI', 'example-addon', 'xpi'],
    ['edge', 'CRX', 'abcdefghijklmnopabcdefghijklmnop', 'crx'],
  ] as const)(
    'downloads %s extension package directly without an install link and supports pop-out tab',
    async (store, format, id, ext) => {
      const node = document.createElement('div');
      const onOpen = vi.fn(async (_query: string) => {});
      downloadStorePackage.mockResolvedValueOnce({
        blob: new Blob([new Uint8Array([9, 8, 7])], { type: 'application/octet-stream' }),
        filename: `${id}-1.0.${ext}`,
        version: '1.0',
        sha256: 'abc123',
        hashMatched: true,
        identitySignatureVerified: ext === 'crx',
      });

      render(h(StorePanel, { target: { store, id, name: 'Example' }, ru: true, onOpen }), node);
      try {
        expect(node.querySelector('button.primary')?.textContent).toContain('Скачать ' + format);
        expect(node.querySelector('a')).toBeNull();
        expect(downloadStorePackage).not.toHaveBeenCalled();

        await act(async () => {
          (node.querySelector('button.primary') as HTMLButtonElement).click();
          await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(downloadStorePackage).toHaveBeenCalledTimes(1);
        expect(node.querySelector('a[download]')?.getAttribute('download')).toBe(`${id}-1.0.${ext}`);
        expect(onOpen).not.toHaveBeenCalled();

        await act(async () => {
          (node.querySelector('.store-popout-link') as HTMLButtonElement).click();
          await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(onOpen).toHaveBeenCalledWith(`store=${store}&id=${id}&autostart=1`);
      } finally {
        render(null, node);
      }
    },
  );

  it('offers only APK for AppGallery and recovers from download errors on retry', async () => {
    const node = document.createElement('div');
    const onOpen = vi.fn(async () => {});
    downloadStorePackage
      .mockRejectedValueOnce(new Error('https://secret.example/token=123'))
      .mockResolvedValueOnce({
        blob: new Blob([new Uint8Array([5, 6])], { type: 'application/octet-stream' }),
        filename: 'com.example.app-123.apk',
        apk: { packageName: 'com.example.app', versionCode: 123, parts: 1 },
      });

    render(
      h(StorePanel, { target: { store: 'gallery', id: 'C12345', name: 'AppGallery' }, ru: false, onOpen }),
      node,
    );
    const button = node.querySelector('button.primary') as HTMLButtonElement;
    expect(button.textContent).toBe('Download APK');

    await act(async () => {
      button.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    const alert = node.querySelector('[role=alert]');
    expect(alert?.textContent).toBe('Download failed. Check access or try the web downloader.');
    expect(alert?.textContent).not.toContain('secret.example');
    expect(node.querySelector('.store-fallback-link')).not.toBeNull();
    expect(node.querySelector('.store-copy-log-btn')).not.toBeNull();
    expect(node.querySelector('.store-open-log-btn')).not.toBeNull();

    const retryBtn = node.querySelector('button.primary') as HTMLButtonElement;
    expect(retryBtn.textContent).toBe('Retry');
    await act(async () => {
      retryBtn.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(node.querySelector('[role=alert]')).toBeNull();
    expect(node.querySelector('a[download]')?.getAttribute('download')).toBe('com.example.app-123.apk');
    render(null, node);
  });
});
