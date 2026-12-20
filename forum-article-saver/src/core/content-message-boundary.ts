import type { Msg } from './messages';
import type { Format } from './types';
import { UAE_MARKETS } from './retail-routes';
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 4096): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const bool = (v: unknown): boolean => typeof v === 'boolean';
const format = (v: unknown): v is Format => ['txt','md','json','html','toon'].includes(String(v));
const URL_TYPES = new Set(['fas/price-read','fas/ali-fetch','fas/ali-rendered-read','fas/ozon-rendered-read','fas/ozon-listing-fetch']);
const EMPTY_TYPES = new Set(['fas/ping','fas/page-context','fas/run-status','fas/fast-probe','fas/fast-flush','fas/uae-read','fas/uae-listing-stop','fas/wb-copy','fas/ali-details','fas/ali-copy','fas/ozon-seller-read','fas/ozon-copy','fas/ozon-details','fas/ozon-listing-stop']);
function validRun(raw: Record<string, unknown>): boolean {
  const o = raw.opts;
  if (!record(o) || !['download','copy'].includes(String(raw.action)) || !['txt','md','json','html','toon'].includes(String(o.format)) ||
      !['ru','en'].includes(String(o.lang)) || !Number.isFinite(o.percent) || (o.percent as number) < 0 || (o.percent as number) > 100 ||
      !bool(o.comments) || !Number.isSafeInteger(o.maxDepth) || (o.maxDepth as number) < 0 ||
      !(o.minScore === null || typeof o.minScore === 'number' && Number.isFinite(o.minScore)) || !bool(o.links) ||
      !['none','alt','url','download'].includes(String(o.images)) || !bool(o.code) || !bool(o.quotes) ||
      !Number.isSafeInteger(o.concurrency) || (o.concurrency as number) < 1 || (o.concurrency as number) > 32 ||
      !Number.isFinite(o.delayMs) || (o.delayMs as number) < 0 || (o.delayMs as number) > 60000 ||
      typeof raw.template !== 'string' || raw.template.length > 10000 || !bool(raw.metaHeader) || !bool(raw.fallback) ||
      !['system','light','dark'].includes(String(raw.theme))) return false;
  for (const key of ['attachments','partial','forumCache','skip','resume','recordHistory','mobile','detached']) {
    if (o[key] !== undefined && !bool(o[key]) && key !== 'recordHistory' && key !== 'mobile' && key !== 'detached') return false;
    if (raw[key] !== undefined && !bool(raw[key])) return false;
  }
  if (o.mode !== undefined && !text(o.mode, 80)) return false;
  return true;
}
/** Runtime schema for commands entering a page content script from extension UI/background. */
export function parseContentMessage(raw: unknown): Msg | null {
  if (!record(raw) || !text(raw.type, 80)) return null;
  if (EMPTY_TYPES.has(raw.type)) {
    if (raw.type.endsWith('-copy') && !format(raw.format)) return null;
    return raw as Msg;
  }
  if (raw.type === 'fas/uae-fetch') return text(raw.url) && typeof raw.market === 'string' && Object.hasOwn(UAE_MARKETS, raw.market) ? raw as Msg : null;
  if (URL_TYPES.has(raw.type)) return text(raw.url) && (raw.market === undefined || text(raw.market, 40)) ? raw as Msg : null;
  switch (raw.type) {
    case 'fas/quick-commerce': return (raw.kind==='product'||raw.kind==='listing')&&(raw.lang==='ru'||raw.lang==='en')?raw as Msg:null;
    case 'fas/cancel-run': return text(raw.runId, 80) ? raw as Msg : null;
    case 'fas/fast-watch': return record(raw.session) && text(raw.session.id, 80) && text(raw.session.scopeHash, 128) && Number.isSafeInteger(raw.session.generation) ? raw as Msg : null;
    case 'fas/uae-listing-watch': return text(raw.sessionId, 80) && text(raw.market, 40) && (raw.mode === undefined || ['auto','manual'].includes(String(raw.mode))) ? raw as Msg : null;
    case 'fas/wb-read': return bool(raw.includeListing) && (raw.expand === undefined || bool(raw.expand)) && (raw.watchId === undefined || text(raw.watchId, 80)) && (raw.expected === undefined || text(raw.expected, 2048)) ? raw as Msg : null;
    case 'fas/ali-read': return bool(raw.includeListing) && (raw.loadStore === undefined || bool(raw.loadStore)) && (raw.watchId === undefined || text(raw.watchId, 80)) ? raw as Msg : null;
    case 'fas/ozon-read': return (raw.expand === undefined || bool(raw.expand)) && (raw.watchId === undefined || text(raw.watchId, 80)) ? raw as Msg : null;
    case 'fas/ozon-listing-watch': return text(raw.sessionId, 80) ? raw as Msg : null;
    case 'fas/detect': return bool(raw.fallback) ? raw as Msg : null;
    case 'fas/run': return validRun(raw) ? raw as Msg : null;
    default: return null;
  }
}
export function authorizeContentMessageSender(sender: { id?: string }, extensionId: string): boolean { return sender.id === extensionId; }

