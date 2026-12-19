const CONTROL = new Set(['fas/ali-start','fas/ali-stop','fas/ali-add','fas/ali-clear','fas/ali-listing-mode','fas/ali-resume','fas/ali-pause','fas/ali-mode','fas/ali-retry-partial']);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 128): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const tab = (v: unknown): boolean => v === undefined || Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 2_147_483_647;
export type AliSessionMessage = Record<string, unknown> & { type: string };

/** Validate AliExpress recording messages before session/control dispatch. */
export function parseAliSessionMessage(raw: unknown): AliSessionMessage | null {
  if (!record(raw) || typeof raw.type !== 'string') return null;
  if (raw.type === 'fas/ali-wake') return text(raw.sessionId) ? raw as AliSessionMessage : null;
  if (raw.type === 'fas/ali-observed') {
    const c = raw.capture;
    return text(raw.sessionId) && record(c) && ['listing','product','store'].includes(String(c.kind)) &&
      text(c.pageKey, 4096) && Array.isArray(c.products) && c.products.length <= 500 &&
      Array.isArray(c.sellers) && c.sellers.length <= 100 ? raw as AliSessionMessage : null;
  }
  if (!CONTROL.has(raw.type) || !tab(raw.tabId)) return null;
  if (raw.sessionId !== undefined && !text(raw.sessionId)) return null;
  if (raw.type === 'fas/ali-stop' && !text(raw.sessionId)) return null;
  if (raw.type === 'fas/ali-start' && (raw.replace !== undefined && typeof raw.replace !== 'boolean' ||
      raw.includeListing !== undefined && typeof raw.includeListing !== 'boolean' ||
      raw.mobileMode !== undefined && !['auto','guided'].includes(String(raw.mobileMode)))) return null;
  if (raw.type === 'fas/ali-listing-mode' && raw.includeListing !== undefined && typeof raw.includeListing !== 'boolean') return null;
  if (raw.type === 'fas/ali-mode' && raw.mobileMode !== undefined && !['auto','guided'].includes(String(raw.mobileMode))) return null;
  if (raw.replace !== undefined && typeof raw.replace !== 'boolean') return null;
  return raw as AliSessionMessage;
}
