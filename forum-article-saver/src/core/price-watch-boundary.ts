import type { Product } from './price-watch';

export type PriceWatchMessage = Record<string, unknown> & { type: 'price-watch'; action: string };
export interface PriceWatchSender { url?: string }
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 256;
const minutes = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 525600;
const product = (v: unknown): v is Product => record(v) && typeof v.url === 'string' && v.url.length <= 2048 && typeof v.title === 'string' && v.title.length <= 1000;

/** Price-watch RPC is extension-UI-only; reject unknown actions and malformed arguments. */
export function parsePriceWatchMessage(raw: unknown): PriceWatchMessage | null {
  if (!record(raw) || raw.type !== 'price-watch' || typeof raw.action !== 'string') return null;
  switch (raw.action) {
    case 'customs-rate': return raw.refresh === undefined || typeof raw.refresh === 'boolean' ? raw as PriceWatchMessage : null;
    case 'customs-preview': return product(raw.product) ? raw as PriceWatchMessage : null;
    case 'add': case 'snapshot': return product(raw.product) ? raw as PriceWatchMessage : null;
    case 'check-now': case 'remove': return id(raw.id) ? raw as PriceWatchMessage : null;
    case 'default-interval': return minutes(raw.minutes) ? raw as PriceWatchMessage : null;
    case 'item-interval': return (raw.minutes === null || minutes(raw.minutes)) && id(raw.id) ? raw as PriceWatchMessage : null;
    case 'notify': return id(raw.id) && typeof raw.enabled === 'boolean' ? raw as PriceWatchMessage : null;
    default: return null;
  }
}
export function authorizePriceWatchSender(sender: PriceWatchSender, extensionRoot: string): boolean {
  return typeof sender.url === 'string' && sender.url.startsWith(extensionRoot);
}
