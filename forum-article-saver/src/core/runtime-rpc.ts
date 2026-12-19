import { parseBackgroundMessage, authorizeBackgroundSender } from './background-message-boundary';
import { parseContentMessage, authorizeContentMessageSender } from './content-message-boundary';
import { parsePageCacheRequest, authorizePageCacheSender } from './page-cache';
import { parsePreparedExportRequest, authorizeExportInboxSender } from './export-inbox-model';
import { parsePriceWatchMessage, authorizePriceWatchSender } from './price-watch-boundary';
import { parseAliSessionMessage } from './aliexpress-session-boundary';
import { parseOzonSessionMessage } from './ozon-session-boundary';
import { parseWbSessionMessage } from './wildberries-session-boundary';
import { parseUaeSessionMessage } from './uae-session-boundary';
import { parseFastListingMessage } from './fast-listing-session-boundary';
import { aliKind } from './aliexpress-routes';
import { safeOzonListingUrl } from './ozon-listing';
import { ozonSku } from './ozon';
import { wbKind } from './wildberries-routes';
import { uaeListingMarket, uaeProductKey } from './uae-marketplaces';
import { fastListingMarket } from './fast-listing';

export interface RuntimeRpcSender {
  id?: string; url?: string; frameId?: number; incognito?: boolean;
  tab?: { id?: number; incognito?: boolean };
}
type SenderPolicy='extension-or-authorized-top-page'|'extension'|'extension-or-matching-top-page'|'extension-or-top-page-nonprivate'|'extension-ui'|'extension-ui-or-matching-top-page';
type Capability<M>={sender:SenderPolicy;persistence:'none'|'local'|'local-cache'|'local-export'|'local-price-history'|'local-recording';parse:(raw:unknown)=>M;authorize:(message:M,sender:RuntimeRpcSender,extensionRoot:string,extensionId:string)=>boolean};
const validators={
  background:parseBackgroundMessage,
  content:parseContentMessage,
  pageCache:parsePageCacheRequest,
  exportInbox:parsePreparedExportRequest,
  priceWatch:parsePriceWatchMessage,
  aliSession:parseAliSessionMessage,
  ozonSession:parseOzonSessionMessage,
  wbSession:parseWbSessionMessage,
  uaeSession:parseUaeSessionMessage,
  fastListing:parseFastListingMessage,
};
type CapabilityRegistry={ [K in keyof typeof validators]: Capability<ReturnType<(typeof validators)[K]>> };
const topWebPage=(s:RuntimeRpcSender)=>s.frameId===0&&Number.isSafeInteger(s.tab?.id)&&typeof s.url==='string'&&/^https?:\/\//i.test(s.url);
const extensionPage=(s:RuntimeRpcSender,root:string,id:string)=>s.id===id&&!!s.url?.startsWith(root);

/** One source of truth for each runtime route's payload schema, sender policy and persistence scope. */
export const CAPABILITY_REGISTRY:CapabilityRegistry={
  background:{sender:'extension-or-authorized-top-page',persistence:'local',parse:validators.background,authorize:(m,s,root)=>authorizeBackgroundSender(m as never,s,root)},
  content:{sender:'extension',persistence:'none',parse:validators.content,authorize:(_m,s,_root,id)=>authorizeContentMessageSender(s,id)},
  pageCache:{sender:'extension-or-matching-top-page',persistence:'local-cache',parse:validators.pageCache,authorize:(m,s,root)=>authorizePageCacheSender(m as never,s,root)},
  exportInbox:{sender:'extension-or-top-page-nonprivate',persistence:'local-export',parse:validators.exportInbox,authorize:(_m,s,root)=>authorizeExportInboxSender(s,root)},
  priceWatch:{sender:'extension-ui',persistence:'local-price-history',parse:validators.priceWatch,authorize:(_m,s,root,id)=>authorizePriceWatchSender(s,root)&&extensionPage(s,root,id)},
  aliSession:{sender:'extension-ui-or-matching-top-page',persistence:'local-recording',parse:validators.aliSession,authorize:(m,s,root,id)=>{
    if(extensionPage(s,root,id))return true;
    const type=(m as {type?:string}).type;
    return (type==='fas/ali-wake'||type==='fas/ali-observed')&&topWebPage(s)&&!!aliKind(s.url);
  }},
  ozonSession:{sender:'extension-ui-or-matching-top-page',persistence:'local-recording',parse:validators.ozonSession,authorize:(m,s,root,id)=>{
    if(extensionPage(s,root,id))return true;
    const type=(m as {type?:string}).type;
    return topWebPage(s)&&(type==='fas/ozon-observed'?!!ozonSku(s.url):(type==='fas/ozon-listing-scan-status'||type==='fas/ozon-listing-candidates')&&!!safeOzonListingUrl(s.url!));
  }},
  wbSession:{sender:'extension-ui-or-matching-top-page',persistence:'local-recording',parse:validators.wbSession,authorize:(m,s,root,id)=>extensionPage(s,root,id)||(topWebPage(s)&&(m as {type?:string}).type==='fas/wb-observed'&&!!wbKind(s.url))},
  uaeSession:{sender:'extension-ui-or-matching-top-page',persistence:'local-recording',parse:validators.uaeSession,authorize:(m,s,root,id)=>{
    if(extensionPage(s,root,id))return true;
    if(!topWebPage(s))return false;
    const msg=m as {type?:string;market?:string};
    return msg.type==='fas/uae-visited'?!!uaeProductKey(s.url!,'lavka'):msg.type==='fas/uae-candidates'&&uaeListingMarket(s.url!)===msg.market;
  }},
  fastListing:{sender:'extension-ui-or-matching-top-page',persistence:'local-recording',parse:validators.fastListing,authorize:(m,s,root,id)=>{
    if(extensionPage(s,root,id))return true;
    const msg=m as {type?:string;market?:string};
    return topWebPage(s)&&(msg.type==='fas/fast-observed'||msg.type==='fas/fast-source-changed')&&fastListingMarket(s.url!)===msg.market;
  }},
};
export type RuntimeRpcRoute=keyof typeof CAPABILITY_REGISTRY;
type Message<K extends RuntimeRpcRoute>=ReturnType<(typeof validators)[K]>;

/** Enforce the sender class declared by the same capability that parsed the message. */
export function authorizeRuntimeMessage<K extends RuntimeRpcRoute>(route:K,message:Message<K>,sender:RuntimeRpcSender,extensionRoot:string,extensionId:string):boolean{
  if(!message||sender.incognito===true||sender.tab?.incognito===true)return false;
  const capability=CAPABILITY_REGISTRY[route] as Capability<Message<K>>;
  return capability.authorize(message,sender,extensionRoot,extensionId);
}

/** Runtime schemas remain owned by their domain boundary and are registered with the access policy. */
export function parseRuntimeMessage<K extends RuntimeRpcRoute>(route:K,raw:unknown):Message<K>{
  return CAPABILITY_REGISTRY[route].parse(raw) as Message<K>;
}
