import { describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import { showMobileDownload } from './mobile-download';
import { saveBlob } from './run';

function mobileDoc() {
  const view = new Window({ url: 'https://example.com' });
  const doc = view.document as unknown as Document;
  Object.defineProperty(view.navigator, 'userAgent', {
    configurable: true, value: 'Mozilla/5.0 (Android 16; Mobile; rv:155.0) Gecko/155.0 Firefox/155.0',
  });
  const create = vi.fn(() => 'blob:https://example.com/test-export');
  const revoke = vi.fn();
  Object.defineProperty(view.URL, 'createObjectURL', { configurable: true, value: create });
  Object.defineProperty(view.URL, 'revokeObjectURL', { configurable: true, value: revoke });
  return { doc, view, create, revoke };
}

describe('Firefox Android prepared file export', () => {
  it('creates a visible, native tap-target download link rather than a synthetic click', () => {
    const { doc, create, revoke } = mobileDoc();
    const manually = saveBlob('hello world', 'Экспорт.md', 'md', doc);
    expect(manually).toBe(true);
    expect(create).toHaveBeenCalledOnce();
    const host = doc.querySelector('#fas-mobile-download')!;
    const link = host.shadowRoot!.querySelector('a')!;
    expect(link.download).toBe('Экспорт.md');
    expect(link.href).toContain('blob:');
    expect(link.textContent).toBe('Скачать');
    expect(host.shadowRoot!.textContent).toContain('Файл подготовлен');
    expect(revoke).not.toHaveBeenCalled();
    const close = host.shadowRoot!.querySelector('button.close') as HTMLButtonElement;
    close.click();
    expect(doc.querySelector('#fas-mobile-download')).toBeNull();
    expect(revoke).toHaveBeenCalledOnce();
  });
  it('replaces an older prepared file and releases its Blob URL', () => {
    const { doc, revoke } = mobileDoc();
    showMobileDownload(new Blob(['one']), 'one.txt', doc);
    showMobileDownload(new Blob(['two']), 'two.txt', doc);
    expect(doc.querySelectorAll('#fas-mobile-download')).toHaveLength(1);
    expect(doc.querySelector('#fas-mobile-download')!.shadowRoot!.querySelector('a')!.getAttribute('download')).toBe('two.txt');
    expect(revoke).toHaveBeenCalledOnce();
  });
  it('does not trust Android download completion just because the user tapped', () => {
    const { doc } = mobileDoc();
    showMobileDownload(new Blob(['text']), 'demo.txt', doc);
    const root = doc.querySelector('#fas-mobile-download')!.shadowRoot!;
    root.querySelector('a')!.dispatchEvent(new doc.defaultView!.MouseEvent('click', { bubbles: true }));
    expect(root.querySelector('.note')?.textContent).toContain('Запрос на скачивание');
    expect(doc.querySelector('#fas-mobile-download')).toBeTruthy(); // retry remains possible
  });
});
