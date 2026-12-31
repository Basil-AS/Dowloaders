import { browser } from 'wxt/browser';
import { copyTextToClipboard } from '../core/clipboard';
import { diagnosticLine } from '../core/diagnostic-view';
import type { DiagnosticCode, DiagnosticEvent, DiagnosticInput } from '../core/diagnostics';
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

const STORE_DIAGNOSTIC_MAP: Record<Store, DiagnosticInput['site']> = {
  play: 'Google Play',
  rustore: 'RuStore',
  gallery: 'AppGallery',
  chrome: 'Chrome Web Store',
  firefox: 'Firefox Add-ons',
  edge: 'Edge Add-ons',
};

export function storeDiagnosticSite(store: Store): DiagnosticInput['site'] {
  return STORE_DIAGNOSTIC_MAP[store];
}

export function reportStoreDiagnostic(diagnostic: DiagnosticInput): void {
  try {
    if (typeof browser !== 'undefined' && typeof browser.runtime?.sendMessage === 'function') {
      void browser.runtime.sendMessage({ type: 'fas/diagnostic', diagnostic }).catch(() => {});
    }
  } catch {
    // Unit tests or isolated contexts may not expose browser.runtime.
  }
}

export type ReadyStoreFile = {
  href: string;
  name: string;
  size: number;
} & Pick<StoreFile, 'version' | 'sha256' | 'hashMatched' | 'identitySignatureVerified' | 'apk'>;

function extractHttpStatus(error: unknown): number | undefined {
  const raw = (error as { status?: unknown; playStatus?: unknown } | null);
  const direct = Number(raw?.status ?? raw?.playStatus);
  if (Number.isSafeInteger(direct) && direct >= 100 && direct <= 599) return direct;
  const msg = error instanceof Error ? error.message : '';
  const match = /\bHTTP\s+(\d{3})\b/i.exec(msg);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isSafeInteger(parsed) && parsed >= 100 && parsed <= 599) return parsed;
  }
  return undefined;
}

export function classifyStoreError(
  error: unknown,
  aborted: boolean,
  timedOut: boolean,
): { stage: DiagnosticInput['stage']; code: DiagnosticCode; httpStatus?: number } {
  if (aborted) return { stage: 'control', code: 'CANCELLED' };
  if (timedOut) return { stage: 'download', code: 'TIMEOUT' };
  const err = error as { diagnosticCode?: DiagnosticCode; diagnosticStage?: DiagnosticInput['stage'] } | null;
  const httpStatus = extractHttpStatus(error);
  if (err?.diagnosticCode) {
    return {
      stage: err.diagnosticStage ?? 'download',
      code: err.diagnosticCode,
      ...(httpStatus != null ? { httpStatus } : {}),
    };
  }
  const msg = error instanceof Error ? error.message : '';
  if (httpStatus === 429) return { stage: 'gate', code: 'RATE_LIMIT', httpStatus };
  if (httpStatus === 401 || httpStatus === 403) return { stage: 'request', code: 'BLOCKED', httpStatus };
  if (httpStatus != null) return { stage: 'request', code: 'HTTP_ERROR', httpStatus };
  if (/размер|лимит|512 МиБ/i.test(msg)) return { stage: 'parse', code: 'TOO_LARGE' };
  if (/не соответствует|не подтвержд|подпис|контрольн|хеш/i.test(msg)) return { stage: 'parse', code: 'IDENTITY_MISMATCH' };
  if (/разрешен/i.test(msg)) return { stage: 'control', code: 'PERMISSION' };
  if (/сеть|network|failed to fetch|load failed/i.test(msg)) return { stage: 'request', code: 'NETWORK_ERROR' };
  return { stage: 'download', code: 'FAILED' };
}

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
  if (
    ru &&
    !/https?:\/\/|[?&]\w+=/i.test(detail) &&
    /^[А-Яа-яЁёA-Za-z0-9 .·,:;/()—–-]{1,180}$/u.test(detail) &&
    /[а-я]/i.test(detail)
  ) {
    return detail;
  }
  const status = extractHttpStatus(error);
  if (ru) {
    return status
      ? `Не удалось получить файл (HTTP ${status}). Проверьте доступ к магазину.`
      : 'Не удалось получить файл. Проверьте доступ к магазину.';
  }
  return status
    ? `Download failed (HTTP ${status}). Check access or try the web downloader.`
    : 'Download failed. Check access or try the web downloader.';
}

export async function copyStoreErrorLog(
  store: Store,
  id: string,
  uiMessage: string,
  ru: boolean,
): Promise<boolean> {
  const site = storeDiagnosticSite(store);
  let version = '';
  let recent: DiagnosticEvent[] = [];
  try {
    if (typeof browser !== 'undefined' && typeof browser.runtime?.getManifest === 'function') {
      version = browser.runtime.getManifest().version ?? '';
    }
    if (typeof browser !== 'undefined' && typeof browser.runtime?.sendMessage === 'function') {
      const report = (await browser.runtime.sendMessage({ type: 'fas/debug-read' })) as {
        version?: string;
        events?: DiagnosticEvent[];
      } | null;
      if (report?.version) version = report.version;
      if (Array.isArray(report?.events)) {
        recent = report.events.filter(e => e.site === site).slice(-20);
      }
    }
  } catch {
    // Fall back to header + UI message if background log is unreachable.
  }
  const header = `Dowloaders${version ? ' v' + version : ''} · ${new Date().toISOString()} · ${site} · ${id}`;
  const statusLine = (ru ? 'Статус: ' : 'Status: ') + (uiMessage || (ru ? 'Ошибка загрузки' : 'Download failed'));
  const lines = [header, statusLine, ...recent.map(e => diagnosticLine(e, ru))];
  try {
    await copyTextToClipboard(lines.join('\n'));
    return true;
  } catch {
    return false;
  }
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
  const site = storeDiagnosticSite(store);
  const startedAt = Date.now();
  reportStoreDiagnostic({ site, stage: 'download', code: 'RUN', command: 'download', item: id });
  try {
    const result = await download(id, {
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
    reportStoreDiagnostic({
      site,
      stage: 'delivery',
      code: 'OK',
      command: 'download',
      item: id,
      durationMs: Date.now() - startedAt,
      ...(result.apk ? { total: result.apk.parts } : {}),
    });
    return result;
  } catch (error) {
    const aborted = opts.signal.aborted;
    const reasonName = (opts.signal.reason as { name?: string } | undefined)?.name;
    const timedOut = aborted && reasonName === 'TimeoutError';
    const info = classifyStoreError(error, aborted && !timedOut, timedOut);
    reportStoreDiagnostic({
      site,
      stage: info.stage,
      code: info.code,
      command: 'download',
      item: id,
      durationMs: Date.now() - startedAt,
      ...(info.httpStatus != null ? { httpStatus: info.httpStatus } : {}),
    });
    throw error;
  }
}
