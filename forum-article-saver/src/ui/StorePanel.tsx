import { useState } from 'preact/hooks';
import type { detectStore } from '../sites/stores';
import { IconDownload } from './icons';

type Props = {
  target: NonNullable<ReturnType<typeof detectStore>>;
  ru: boolean;
  onOpen: (query: string) => Promise<unknown>;
};

export function StorePanel({ target, ru, onOpen }: Props) {
  const [state, setState] = useState<'idle' | 'opening' | 'error'>('idle');
  const format = target.store === 'gallery' ? 'APK' : 'APK / APKS';
  async function open() {
    setState('opening');
    try {
      // Only pass the normalized identifiers. Never forward a tab URL or its query.
      await onOpen(new URLSearchParams({ store: target.store, id: target.id }).toString());
      setState('idle');
    } catch {
      setState('error');
    }
  }
  return (
    <section class="store-panel" aria-label={target.name}>
      <div class="store-identity">
        <span class="muted small">{target.store === 'gallery' && !target.id.includes('.') ? 'AppGallery ID' : ru ? 'Имя пакета' : 'Package name'}</span>
        <bdi class="mono">{target.id}</bdi>
      </div>
      <button type="button" class="btn primary" disabled={state === 'opening'} onClick={open}>
        <IconDownload />
        {ru ? 'Скачать' : 'Download'} {format}
      </button>
      {target.store === 'play' && (
        <a class="small" target="_blank" rel="noopener noreferrer"
          href={'https://play.google.com/store/apps/details?id=' + encodeURIComponent(target.id)}>
          {ru ? 'Установить на устройство через Google Play' : 'Install on a device via Google Play'}
        </a>
      )}
      {state === 'error' && <p role="alert">{ru ? 'Не удалось открыть вкладку загрузки.' : 'Could not open the download tab.'}</p>}
    </section>
  );
}
