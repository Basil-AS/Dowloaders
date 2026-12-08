import { WATCH_ERRORS,type WatchErrorCode } from './price-watch-reader';
import { EXPORT_FAILURE_CODES,type ExportFailureCode,type ExportFailureDetail } from './export-failure';
import { browser } from 'wxt/browser';
import { ALI_READ_CODES,type AliReadDiagnostic, type AliListingSource } from './aliexpress';
const KEY='fasDiagnosticLog',LIMIT=200;
const SITES=['AliExpress','Ozon','Wildberries','Export','4PDA'] as const;
const STAGES=['html','render-start','render-result','queue-result','phase','request','discover','price-check','cache','download','parse'] as const;
const EXTRA_CODES=['OK','FAILED','PAUSED','DONE','RUN','READY','BLOCKED','CANCELLED','MESSAGING'] as const;
type Code=AliReadDiagnostic['code']|typeof EXTRA_CODES[number]|ExportFailureCode|WatchErrorCode;
export interface DiagnosticInput {
  site:typeof SITES[number];stage:typeof STAGES[number];code:Code;
  done?:number;total?:number;failed?:number;page?:number;
  item?:string;tabId?:number;durationMs?:number;detail?:AliReadDiagnostic;catalog?:AliListingSource|'brand';discovered?:number;adapter?:string;platform?:'android'|'desktop';layout?:ExportFailureDetail['layout'];
}
interface Event extends DiagnosticInput{at:number}
const int=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
/** Whitelist fields, codes and public numeric marketplace IDs. Never accept arbitrary messages/URLs/HTML. */
export function sanitizeDiagnostic(input:DiagnosticInput,at=Date.now()):Event|null{
  if(!SITES.includes(input.site)||!STAGES.includes(input.stage)||![...ALI_READ_CODES,...EXTRA_CODES,...EXPORT_FAILURE_CODES,...WATCH_ERRORS].includes(input.code))return null;
  const e:Event={at,site:input.site,stage:input.stage,code:input.code};
  if(typeof input.item==='string'&&/^(?:1_)?\d{3,20}$/.test(input.item))e.item=input.item;
  if(int(input.tabId,2**31-1))e.tabId=input.tabId;
  for(const key of ['done','total','failed','page'] as const)if(int(input[key],1_000_000))e[key]=input[key];
  if(int(input.durationMs,3600000))e.durationMs=input.durationMs;
  if(input.catalog==='search'||input.catalog==='category'||input.catalog==='store'||input.catalog==='brand')e.catalog=input.catalog;
  if(int(input.discovered,100000))e.discovered=input.discovered;
  if(['4pda','xenforo','chatgpt','github','habr','reddit','discourse','generic'].includes(input.adapter??''))e.adapter=input.adapter;
  if(input.platform==='android'||input.platform==='desktop')e.platform=input.platform;
  if(input.layout==='mobile'||input.layout==='desktop'||input.layout==='unknown')e.layout=input.layout;
  const d=input.detail;
  if(d&&ALI_READ_CODES.includes(d.code)){
    e.detail={code:d.code};
    if(int(d.status,599))e.detail.status=d.status;
    if(int(d.bytes,8000000))e.detail.bytes=d.bytes;
    if(d.identity&&['url','canonical','widget','sku','sku-unverified','redirect'].includes(d.identity))e.detail.identity=d.identity;
    for(const k of ['context','skeleton','price','description','characteristics'] as const)if(typeof d[k]==='boolean')e.detail[k]=d[k];
  }
  return e;
}
let queue:Promise<unknown>=Promise.resolve();
const serial=<T>(fn:()=>Promise<T>):Promise<T>=>{const job=queue.then(fn);queue=job.catch(()=>{});return job;};
async function entries():Promise<Event[]>{
  const raw=(await browser.storage.local.get(KEY))[KEY];
  if(!Array.isArray(raw))return [];
  return raw.slice(-LIMIT).flatMap(x=>{
    if(!x||typeof x!=='object'||!int(x.at,Number.MAX_SAFE_INTEGER))return [];
    const e=sanitizeDiagnostic(x,x.at);return e?[e]:[];
  });
}
export function logDiagnostic(input:DiagnosticInput):Promise<void>{
  const event=sanitizeDiagnostic(input);
  if(!event)return Promise.resolve();
  return serial(async()=>{const before=await entries();await browser.storage.local.set({[KEY]:[...before,event].slice(-LIMIT)});}).catch(()=>{});
}
export function readDiagnostics(){
  return serial(async()=>({schemaVersion:1,version:browser.runtime.getManifest().version,exportedAt:new Date().toISOString(),events:await entries()}));
}
export function clearDiagnostics(){return serial(()=>browser.storage.local.remove(KEY));}
