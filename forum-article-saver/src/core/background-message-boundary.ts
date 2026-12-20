import type { Msg } from './messages';
import { sanitizeDiagnostic } from './diagnostics';

export type BackgroundMessage = Msg | { type: 'fas/recovery-status' };
export interface MessageSenderLike {
  url?: string;
  frameId?: number;
  tab?: { id?: number; incognito?: boolean };
  incognito?: boolean;
}

type RecordLike = Record<string, unknown>;
const record = (value: unknown): value is RecordLike => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max = 2048): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
const bool = (value: unknown): value is boolean | undefined => value === undefined || typeof value === 'boolean';
const objectHas = (value: unknown, keys: string[]): value is RecordLike => record(value) && keys.every(key => key in value);

function progress(value: unknown): boolean {
  if (!objectHas(value, ['done', 'total']) || !integer(value.done, 1_000_000) || !integer(value.total, 1_000_000)) return false;
  return (value.current === undefined || text(value.current, 512)) &&
    (value.stage === undefined || ['cache', 'download', 'parse'].includes(String(value.stage))) &&
    (value.page === undefined || integer(value.page, 1_000_000)) &&
    (value.failed === undefined || integer(value.failed, 1_000_000)) &&
    (value.waitMs === undefined || integer(value.waitMs, 86_400_000)) &&
    (value.httpStatus === undefined || integer(value.httpStatus, 599) && value.httpStatus >= 100) &&
    (value.pageError === undefined || text(value.pageError, 80));
}

function phase(value: unknown): boolean {
  if (!record(value) || !['run', 'paused', 'ready', 'done', 'cancelled', 'failed'].includes(String(value.kind))) return false;
  if (value.runId !== undefined && !text(value.runId, 80)) return false;
  if (value.site !== undefined && !text(value.site, 160)) return false;
  switch (value.kind) {
    case 'run': return (value.done === undefined || integer(value.done, 1_000_000)) &&
      (value.total === undefined || integer(value.total, 1_000_000)) &&
      (value.current === undefined || text(value.current, 512)) &&
      (value.stage === undefined || ['cache', 'download', 'parse'].includes(String(value.stage))) &&
      (value.page === undefined || integer(value.page, 1_000_000)) &&
      (value.failed === undefined || integer(value.failed, 1_000_000)) &&
      (value.waitMs === undefined || integer(value.waitMs, 86_400_000)) &&
      (value.command === undefined || ['download', 'copy'].includes(String(value.command)));
    case 'paused': return ['download', 'copy'].includes(String(value.action)) && integer(value.done, 1_000_000) && integer(value.total, 1_000_000) && typeof value.skippable === 'boolean' && text(value.text, 500);
    case 'ready': return text(value.filename, 240) && (value.inboxId === undefined || text(value.inboxId, 100));
    case 'done': return bool(value.warning);
    case 'cancelled': return text(value.text, 500);
    case 'failed': return text(value.text, 500) && (value.reason === undefined || text(value.reason, 80));
    default: return false;
  }
}

/** Runtime validation for messages consumed by background.ts before any dispatch. */
export function parseBackgroundMessage(raw: unknown): BackgroundMessage | null {
  if (!record(raw) || !text(raw.type, 80)) return null;
  switch (raw.type) {
    case 'fas/recovery-status': return raw as BackgroundMessage;
    case 'fas/exchange-rates':
      if (raw.currencies !== undefined && (!Array.isArray(raw.currencies) || raw.currencies.length > 20 || raw.currencies.some(c => typeof c !== 'string' || !/^[A-Z]{3}$/.test(c)))) return null;
      return raw as BackgroundMessage;
    case 'fas/progress':
      return progress(raw.progress) && (raw.runId === undefined || text(raw.runId, 80)) ? raw as BackgroundMessage : null;
    case 'fas/gate':
      return text(raw.host, 260) && bool(raw.clear) && bool(raw.checkOnly) ? raw as BackgroundMessage : null;
    case 'fas/ban':
      return text(raw.host, 260) && integer(raw.status, 599) && raw.status >= 100 && (raw.retryAfterMs === null || integer(raw.retryAfterMs, 86_400_000)) ? raw as BackgroundMessage : null;
    case 'fas/phase': return phase(raw.phase) ? raw as BackgroundMessage : null;
    case 'fas/diagnostic': return sanitizeDiagnostic(raw.diagnostic as never) ? raw as BackgroundMessage : null;
    case 'fas/debug-read': case 'fas/debug-clear': case 'fas/work': case 'fas/work-clear': case 'fas/recent-web-tab':
      return raw as BackgroundMessage;
    case 'fas/work-cancel': return integer(raw.tabId, 2_147_483_647) && text(raw.runId, 80) ? raw as BackgroundMessage : null;
    case 'fas/history-add': {
      const e = raw.entry;
      if (!objectHas(e, ['ts', 'title', 'url', 'site', 'filename', 'count', 'format']) || !integer(e.ts) ||
          !text(e.title, 1000) || !text(e.url, 4096) || !text(e.site, 160) || !text(e.filename, 300) ||
          !integer(e.count, 1_000_000) || !['txt', 'md', 'json', 'html', 'toon'].includes(String(e.format))) return null;
      try { if (!['http:', 'https:'].includes(new URL(e.url).protocol)) return null; } catch { return null; }
      return raw as BackgroundMessage;
    }
    case 'fas/state': return integer(raw.tabId, 2_147_483_647) ? raw as BackgroundMessage : null;
    case 'fas/fetch': {
      if (!text(raw.url, 4096) || (raw.method !== undefined && !['GET', 'HEAD', 'POST'].includes(String(raw.method))) ||
          (raw.body !== undefined && (typeof raw.body !== 'string' || raw.body.length > 1_000_000))) return null;
      if (raw.headers !== undefined && (!record(raw.headers) || Object.entries(raw.headers).some(([k, v]) => k.length > 100 || typeof v !== 'string' || v.length > 8192))) return null;
      try { if (!['http:', 'https:'].includes(new URL(raw.url).protocol)) return null; } catch { return null; }
      return raw as BackgroundMessage;
    }
    default: return null;
  }
}

const EXTENSION_ONLY = new Set(['fas/recovery-status', 'fas/exchange-rates', 'fas/debug-read', 'fas/debug-clear', 'fas/work', 'fas/work-clear', 'fas/work-cancel', 'fas/recent-web-tab', 'fas/state']);
const PAGE_ONLY = new Set(['fas/progress', 'fas/gate', 'fas/ban', 'fas/phase', 'fas/history-add']);

/** Gate each background route by the sender class it is designed to serve. */
export function authorizeBackgroundSender(message: BackgroundMessage, sender: MessageSenderLike, extensionRoot: string): boolean {
  if (sender.incognito === true || sender.tab?.incognito === true) return false;
  const isExtension = typeof sender.url === 'string' && sender.url.startsWith(extensionRoot);
  const pageUrl = typeof sender.url === 'string' && /^https?:\/\//i.test(sender.url) ? sender.url : undefined;
  const isTopPage = !!pageUrl && integer(sender.tab?.id, 2_147_483_647) && sender.frameId === 0;
  if (EXTENSION_ONLY.has(message.type)) return isExtension;
  if (PAGE_ONLY.has(message.type) && !isTopPage) return false;
  if (message.type === 'fas/fetch' && !isExtension && !isTopPage) return false;
  if (message.type === 'fas/diagnostic' && !isExtension && !isTopPage) return false;
  if (message.type === 'fas/gate' || message.type === 'fas/ban') {
    try { if (new URL(pageUrl!).host.toLowerCase() !== message.host.toLowerCase()) return false; } catch { return false; }
  }
  return true;
}
