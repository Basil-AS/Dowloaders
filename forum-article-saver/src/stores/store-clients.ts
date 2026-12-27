import { isBrowserStore } from '../sites/browser-stores';
import { storeFormat, type Store } from '../sites/stores';
import {
  browserPackageFetch,
  chromeOrigins,
  downloadChrome,
  downloadEdge,
  downloadFirefox,
  edgeOrigins,
  firefoxOrigins,
} from './browser-packages';
import { downloadGallery, galleryOrigins } from './gallery';
import { downloadPlay, playOrigins } from './play';
import { downloadRustore, rustoreOrigins } from './rustore';
import { storeFetch } from './transport';
import type { StoreFile } from './types';

export const STORE_CLIENTS = {
  play: { origins: playOrigins, download: downloadPlay },
  rustore: { origins: rustoreOrigins, download: downloadRustore },
  gallery: { origins: galleryOrigins, download: downloadGallery },
  chrome: { origins: chromeOrigins, download: downloadChrome },
  firefox: { origins: firefoxOrigins, download: downloadFirefox },
  edge: { origins: edgeOrigins, download: downloadEdge },
} as const;

export type ReadyStoreFile = {
  href: string;
  name: string;
  size: number;
} & Pick<StoreFile, 'version' | 'sha256' | 'hashMatched' | 'identitySignatureVerified' | 'apk'>;

export function formatStoreDownloadError(
  error: unknown,
  ru: boolean,
  aborted: boolean,
  timedOut: boolean,
): string {
  if (aborted) return ru ? 'Загрузка отменена' : 'Download cancelled';
  if (timedOut) return ru ? 'Время ожидания истекло.' : 'Download timed out.';
  const detail = error instanceof Error ? error.message : '';
  // Never show raw request URLs, signed query strings or upstream payloads.
  if (ru && /^[А-Яа-яЁёA-Za-z0-9 .·,;()—–-]{1,160}$/u.test(detail) && /[а-я]/i.test(detail)) {
    return detail;
  }
  return ru
    ? 'Не удалось получить файл. Проверьте доступ к магазину.'
    : 'Download failed. Check access or try the web downloader.';
}

export async function downloadStorePackage(
  store: Store,
  id: string,
  opts: {
    signal: AbortSignal;
    ru: boolean;
    onProgress?: (text: string) => void;
    onPercent?: (pct: number | undefined) => void;
  },
): Promise<StoreFile> {
  const { origins, download } = STORE_CLIENTS[store];
  const format = storeFormat(store);
  return download(id, {
    signal: opts.signal,
    fetch: isBrowserStore(store)
      ? browserPackageFetch(store, opts.signal)
      : storeFetch(origins, opts.signal),
    transfer: (bytes, total) => {
      opts.onPercent?.(
        Number.isFinite(bytes) && Number.isFinite(total) && total > 0
          ? Math.max(0, Math.min(100, Math.floor((100 * bytes) / total)))
          : undefined,
      );
    },
    progress: text => {
      opts.onProgress?.(opts.ru ? text : 'Preparing ' + format + '…');
    },
  });
}
