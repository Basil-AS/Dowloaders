import { parseBackgroundMessage } from './background-message-boundary';
import { parseContentMessage } from './content-message-boundary';
import { parsePageCacheRequest } from './page-cache';
import { parsePreparedExportRequest } from './export-inbox-model';
import { parsePriceWatchMessage } from './price-watch-boundary';
import { parseAliSessionMessage } from './aliexpress-session-boundary';
import { parseOzonSessionMessage } from './ozon-session-boundary';
import { parseWbSessionMessage } from './wildberries-session-boundary';
import { parseUaeSessionMessage } from './uae-session-boundary';
import { parseFastListingMessage } from './fast-listing-session-boundary';
import { authorizeBackgroundSender } from './background-message-boundary';
import { authorizeContentMessageSender } from './content-message-boundary';
import { authorizePageCacheSender } from './page-cache';
import { authorizeExportInboxSender } from './export-inbox-model';
import { authorizePriceWatchSender } from './price-watch-boundary';
import { aliKind } from './aliexpress-routes';
import { safeOzonListingUrl } from './ozon-listing';
import { ozonSku } from './ozon';
import { wbKind } from './wildberries-routes';
import { uaeListingMarket, uaeProductKey } from './uae-marketplaces';
import { fastListingMarket } from './fast-listing';

/** Sender/access intent documented at the runtime boundary for each domain route. */
export const CAPABILITY_REGISTRY = {
  background: { sender: 'extension-or-authorized-top-page', persistence: 'local' },
  content: { sender: 'extension', persistence: 'none' },
  pageCache: { sender: 'extension-or-matching-top-page', persistence: 'local-cache' },
  exportInbox: { sender: 'extension-or-top-page-nonprivate', persistence: 'local-export' },
  priceWatch: { sender: 'extension-ui', persistence: 'local-price-history' },
  aliSession: { sender: 'extension-ui-or-matching-top-page', persistence: 'local-recording' },
  ozonSession: { sender: 'extension-ui-or-matching-top-page', persistence: 'local-recording' },
  wbSession: { sender: 'extension-ui-or-matching-top-page', persistence: 'local-recording' },
  uaeSession: { sender: 'extension-ui-or-matching-top-page', persistence: 'local-recording' },
  fastListing: { sender: 'extension-ui-or-matching-top-page', persistence: 'local-recording' },
} as const;

const validators = {
  background: parseBackgroundMessage,
  content: parseContentMessage,
  pageCache: parsePageCacheRequest,
  exportInbox: parsePreparedExportRequest,
  priceWatch: parsePriceWatchMessage,
  aliSession: parseAliSessionMessage,
  ozonSession: parseOzonSessionMessage,
  wbSession: parseWbSessionMessage,
  uaeSession: parseUaeSessionMessage,
  fastListing: parseFastListingMessage,
} satisfies { [K in keyof typeof CAPABILITY_REGISTRY]: (raw: unknown) => unknown };
export type RuntimeRpcRoute = keyof typeof CAPABILITY_REGISTRY;

export interface RuntimeRpcSender {
  id?: string; url?: string; frameId?: number; incognito?: boolean;
  tab?: { id?: number; incognito?: boolean };
}
const topWebPage = (s: RuntimeRpcSender) => s.frameId === 0 && Number.isSafeInteger(s.tab?.id) &&
  typeof s.url === 'string' && /^https?:\/\//i.test(s.url);
const extensionPage = (s: RuntimeRpcSender, root: string, id: string) => s.id === id && !!s.url?.startsWith(root);

/** Enforce the sender class declared by each capability before its handler runs. */
export function authorizeRuntimeMessage<K extends RuntimeRpcRoute>(route: K, message: ReturnType<(typeof validators)[K]>, sender: RuntimeRpcSender, extensionRoot: string, extensionId: string): boolean {
  if (!message) return false;
  // Private-window pages and extension UIs must not persist page-derived data
  // into the normal profile's recordings, cache, history or monitoring state.
  if (sender.incognito === true || sender.tab?.incognito === true) return false;
  switch (route) {
    case 'background': return authorizeBackgroundSender(message as never, sender, extensionRoot);
    case 'content': return authorizeContentMessageSender(sender, extensionId);
    case 'pageCache': return authorizePageCacheSender(message as never, sender, extensionRoot);
    case 'exportInbox': return authorizeExportInboxSender(sender, extensionRoot);
    case 'priceWatch': return authorizePriceWatchSender(sender, extensionRoot) && extensionPage(sender, extensionRoot, extensionId);
    case 'aliSession': {
      if (extensionPage(sender, extensionRoot, extensionId)) return true;
      const type = (message as { type?: string }).type;
      return (type === 'fas/ali-wake' || type === 'fas/ali-observed') && topWebPage(sender) && !!aliKind(sender.url);
    }
    case 'ozonSession': {
      if (extensionPage(sender, extensionRoot, extensionId)) return true;
      const type = (message as { type?: string }).type;
      return topWebPage(sender) && (type === 'fas/ozon-observed' ? !!ozonSku(sender.url) :
        (type === 'fas/ozon-listing-scan-status' || type === 'fas/ozon-listing-candidates') && !!safeOzonListingUrl(sender.url!));
    }
    case 'wbSession': return extensionPage(sender, extensionRoot, extensionId) ||
      (topWebPage(sender) && (message as { type?: string }).type === 'fas/wb-observed' && !!wbKind(sender.url));
    case 'uaeSession': {
      if (extensionPage(sender, extensionRoot, extensionId)) return true;
      if (!topWebPage(sender)) return false;
      const m = message as { type?: string; market?: string };
      return m.type === 'fas/uae-visited' ? !!uaeProductKey(sender.url!, 'lavka') :
        m.type === 'fas/uae-candidates' && uaeListingMarket(sender.url!) === m.market;
    }
    case 'fastListing': {
      if (extensionPage(sender, extensionRoot, extensionId)) return true;
      const m = message as { type?: string; market?: string };
      return topWebPage(sender) && (m.type === 'fas/fast-observed' || m.type === 'fas/fast-source-changed') && fastListingMarket(sender.url!) === m.market;
    }
  }
}

/** Shared schema entrypoint; route-specific validators keep domain shapes authoritative. */
export function parseRuntimeMessage<K extends RuntimeRpcRoute>(route: K, raw: unknown): ReturnType<(typeof validators)[K]> {
  return validators[route](raw) as ReturnType<(typeof validators)[K]>;
}
