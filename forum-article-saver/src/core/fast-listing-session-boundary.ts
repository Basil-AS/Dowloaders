import { marketplaces, type MarketId } from './marketplaces';
import { FAST_BATCH } from './fast-listing';
const CONTROL = new Set(['fas/fast-start','fas/fast-resume','fas/fast-append','fas/fast-pause','fas/fast-stop','fas/fast-clear']);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 256): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const tab = (v: unknown): boolean => v === undefined || Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 2_147_483_647;
const market = (v: unknown): v is MarketId => typeof v === 'string' && Object.hasOwn(marketplaces, v);
export type FastListingMessage = Record<string, unknown> & { type: string };
export function parseFastListingMessage(raw: unknown): FastListingMessage | null {
  if (!record(raw) || typeof raw.type !== 'string' || !market(raw.market)) return null;
  if (raw.type === 'fas/fast-observed' || raw.type === 'fas/fast-source-changed') {
    if (!text(raw.sessionId) || !Number.isSafeInteger(raw.generation) || (raw.generation as number) < 0 || !text(raw.scopeHash, 128)) return null;
    if (raw.type === 'fas/fast-observed') {
      if (!Array.isArray(raw.rows) || raw.rows.length > FAST_BATCH) return null;
      try { if (new TextEncoder().encode(JSON.stringify(raw.rows)).length > 1024 * 1024) return null; } catch { return null; }
    }
    return raw as FastListingMessage;
  }
  if (!CONTROL.has(raw.type) || !tab(raw.tabId) || raw.replace !== undefined && typeof raw.replace !== 'boolean') return null;
  return raw as FastListingMessage;
}
