const CONTROL = new Set(['fas/ozon-start','fas/ozon-stop','fas/ozon-add','fas/ozon-clear','fas/ozon-queue-clear','fas/ozon-listing-mode','fas/ozon-listing-rescan','fas/ozon-listing-enrich','fas/ozon-mode','fas/ozon-resume','fas/ozon-pause']);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 256): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const tab = (v: unknown): boolean => v === undefined || Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 2_147_483_647;
export type OzonSessionMessage = Record<string, unknown> & { type: string };

/** Validate message payloads before Ozon session state or queues are touched. */
export function parseOzonSessionMessage(raw: unknown): OzonSessionMessage | null {
  if (!record(raw) || typeof raw.type !== 'string') return null;
  if (raw.type === 'fas/ozon-health' || raw.type === 'fas/ozon-snapshot') return raw as OzonSessionMessage;
  if (raw.type === 'fas/ozon-observed') {
    const p = raw.product;
    return text(raw.sessionId) && record(p) && text(p.sku, 64) && text(p.url, 2048) ? raw as OzonSessionMessage : null;
  }
  if (raw.type === 'fas/ozon-listing-scan-status') {
    return text(raw.sessionId) && text(raw.sourceUrl, 2048) && typeof raw.foundResults === 'boolean' &&
      Number.isSafeInteger(raw.candidateCount) && (raw.candidateCount as number) >= 0 && (raw.candidateCount as number) <= 10000 &&
      typeof raw.hasCandidates === 'boolean' ? raw as OzonSessionMessage : null;
  }
  if (raw.type === 'fas/ozon-listing-candidates') {
    const rows = raw.candidates;
    return text(raw.sessionId) && text(raw.sourceUrl, 2048) && Array.isArray(rows) && rows.length <= 512 &&
      rows.every(c => record(c) && text(c.sku, 64) && text(c.url, 2048) && Number.isSafeInteger(c.position) &&
        (c.position as number) >= 0 && (c.position as number) <= 100000 && (c.passId === undefined || text(c.passId, 128)))
      ? raw as OzonSessionMessage : null;
  }
  if (!CONTROL.has(raw.type) || !tab(raw.tabId)) return null;
  if (raw.sessionId !== undefined && !text(raw.sessionId)) return null;
  if (raw.type === 'fas/ozon-stop' && !text(raw.sessionId)) return null;
  for (const key of ['replace','enabled']) if (raw[key] !== undefined && typeof raw[key] !== 'boolean') return null;
  if (raw.mobileMode !== undefined && !['auto','guided'].includes(String(raw.mobileMode))) return null;
  return raw as OzonSessionMessage;
}
