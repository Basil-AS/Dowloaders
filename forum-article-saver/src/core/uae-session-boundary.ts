import { UAE_MARKETS, type UaeMarketId, type UaeProduct } from './uae-marketplaces';
const CONTROL = new Set(['fas/uae-start','fas/uae-add','fas/uae-stop','fas/uae-pause','fas/uae-resume','fas/uae-clear','fas/uae-listing-mode','fas/uae-queue-clear']);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 2048): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const tab = (v: unknown): boolean => v === undefined || Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 2_147_483_647;
const market = (v: unknown): v is UaeMarketId => typeof v === 'string' && Object.hasOwn(UAE_MARKETS, v);
function product(v: unknown, source: 'product'|'listing'): v is UaeProduct {
  return record(v) && v.source === source && text(v.url) && typeof v.name === 'string' && v.name.length <= 1000 &&
    (v.sku === null || typeof v.sku === 'string' && v.sku.length <= 256);
}
export type UaeSessionMessage = Record<string, unknown> & { type: string };
export function parseUaeSessionMessage(raw: unknown): UaeSessionMessage | null {
  if (!record(raw) || typeof raw.type !== 'string') return null;
  if (raw.type === 'fas/uae-visited') return raw.market === 'lavka' && text(raw.sessionId) && product(raw.product,'product') ? raw as UaeSessionMessage : null;
  if (raw.type === 'fas/uae-candidates') return market(raw.market) && text(raw.sessionId) && text(raw.sourceUrl) && Array.isArray(raw.candidates) &&
    raw.candidates.length <= 200 && raw.candidates.every(c => product(c,'listing')) ? raw as UaeSessionMessage : null;
  if (!CONTROL.has(raw.type) || !market(raw.market) || !tab(raw.tabId)) return null;
  if (raw.sessionId !== undefined && !text(raw.sessionId)) return null;
  if (raw.type === 'fas/uae-stop' && !text(raw.sessionId)) return null;
  if (raw.replace !== undefined && typeof raw.replace !== 'boolean' || raw.enabled !== undefined && typeof raw.enabled !== 'boolean') return null;
  if (raw.mode !== undefined && !['auto','manual'].includes(String(raw.mode))) return null;
  return raw as UaeSessionMessage;
}
