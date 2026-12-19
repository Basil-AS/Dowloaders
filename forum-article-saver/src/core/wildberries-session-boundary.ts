const CONTROL = new Set(['fas/wb-start','fas/wb-stop','fas/wb-add','fas/wb-clear','fas/wb-resume','fas/wb-pause','fas/wb-mode']);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 256): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const tab = (v: unknown): boolean => v === undefined || Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 2_147_483_647;
export type WbSessionMessage = Record<string, unknown> & { type: string };
export function parseWbSessionMessage(raw: unknown): WbSessionMessage | null {
  if (!record(raw) || typeof raw.type !== 'string') return null;
  if (raw.type === 'fas/wb-observed') {
    const c = raw.capture;
    return text(raw.sessionId) && record(c) && ['listing','product','store'].includes(String(c.kind)) && text(c.pageKey, 4096) &&
      Array.isArray(c.products) && c.products.length <= 500 && Array.isArray(c.sellers) && c.sellers.length <= 100
      ? raw as WbSessionMessage : null;
  }
  if (!CONTROL.has(raw.type) || !tab(raw.tabId)) return null;
  if (raw.sessionId !== undefined && !text(raw.sessionId)) return null;
  if (raw.type === 'fas/wb-stop' && !text(raw.sessionId)) return null;
  for (const key of ['replace','includeListing']) if (raw[key] !== undefined && typeof raw[key] !== 'boolean') return null;
  if (raw.mobileMode !== undefined && !['auto','guided'].includes(String(raw.mobileMode))) return null;
  return raw as WbSessionMessage;
}
