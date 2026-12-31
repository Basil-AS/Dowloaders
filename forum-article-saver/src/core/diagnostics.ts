import { WATCH_ERRORS,type WatchErrorCode } from './price-watch-reader';
import { EXPORT_FAILURE_CODES,type ExportFailureCode,type ExportFailureDetail } from './export-failure';
import { browser } from 'wxt/browser';
import { ALI_READ_CODES,type AliReadDiagnostic, type AliListingSource } from './aliexpress';
const KEY='fasDiagnosticLog';
export const DIAGNOSTIC_LIMIT=600;
export const STORE_DIAGNOSTIC_SITES=['Google Play','RuStore','AppGallery','Chrome Web Store','Firefox Add-ons','Edge Add-ons'] as const;
const SITES=['AliExpress','Ozon','Wildberries','Export','4PDA','ChatGPT','Claude','Gemini','AI Studio','DeepSeek','GitHub','Habr','Reddit','Discourse','XenForo','Generic','Extension',
  ...STORE_DIAGNOSTIC_SITES,
  'Yandex Market','Yandex Lavka','DNS','Citilink','GGsel','Plati.market','Perekrestok','VkusVill','Ulybka Radugi',
  'Amazon AE','Noon','Carrefour','Sharaf DG','Virgin Megastore','Jumbo','Emax'] as const;
export const isStoreDiagnosticSite=(site:string):site is typeof STORE_DIAGNOSTIC_SITES[number]=>(STORE_DIAGNOSTIC_SITES as readonly string[]).includes(site);
const STAGES=['html','render-start','render-result','queue-result','phase','request','discover','price-check','cache','download','parse','control','messaging','gate','capture','storage','lifecycle','delivery','progress'] as const;
const EXTRA_CODES=['OK','FAILED','PAUSED','DONE','RUN','READY','BLOCKED','CANCELLED','MESSAGING','WAIT','RATE_LIMIT','INTERRUPTED','STORAGE_ERROR','CONTROL_FAILED','CACHE_UNAVAILABLE','BUFFER_LIMIT','TIMEOUT','WARNING','BUSY','HELPER_ACTIVATED'] as const;
export type DiagnosticCode=AliReadDiagnostic['code']|typeof EXTRA_CODES[number]|ExportFailureCode|WatchErrorCode;
const causes=['closed','discarded','loading','replaced','receiver-idle','receiver-changed'] as const;
export interface DiagnosticInput {
  site:typeof SITES[number];stage:typeof STAGES[number];code:DiagnosticCode;
  interruption?:typeof causes[number];
  done?:number;total?:number;failed?:number;page?:number;httpStatus?:number;waitMs?:number;
  taskId?:string;command?:'start'|'stop'|'clear'|'add'|'resume'|'pause'|'mode'|'listing-mode'|'listing-rescan'|'retry-partial'|'cancel'|'copy'|'download';
  item?:string;tabId?:number;durationMs?:number;detail?:AliReadDiagnostic;catalog?:AliListingSource|'brand';discovered?:number;adapter?:string;platform?:'android'|'desktop';layout?:ExportFailureDetail['layout'];
}
export interface DiagnosticEvent extends DiagnosticInput{at:number}
const int=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
function validStoreItem(site:DiagnosticInput['site'],value:string):boolean{
  if(!isStoreDiagnosticSite(site)||value.length>128||/[:/?&=\s]/.test(value))return false;
  if(/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(value))return true;
  if(site==='AppGallery'&&/^C\d{3,16}$/.test(value))return true;
  if((site==='Chrome Web Store'||site==='Edge Add-ons')&&/^[a-p]{32}$/.test(value))return true;
  if(site==='Firefox Add-ons'&&/^[A-Za-z0-9][A-Za-z0-9._-]{1,79}$/.test(value))return true;
  return false;
}
/** Whitelist fields, codes and public marketplace/store identifiers. Never accept arbitrary messages/URLs/HTML. */
export function sanitizeDiagnostic(input:DiagnosticInput,at=Date.now()):DiagnosticEvent|null{
  if(!input||typeof input!=='object')return null;
  if(!SITES.includes(input.site)||!STAGES.includes(input.stage)||![...ALI_READ_CODES,...EXTRA_CODES,...EXPORT_FAILURE_CODES,...WATCH_ERRORS].includes(input.code))return null;
  const e:DiagnosticEvent={at,site:input.site,stage:input.stage,code:input.code};
  if(input.code==='INTERRUPTED'&&input.interruption&&causes.includes(input.interruption))e.interruption=input.interruption;
  if(typeof input.taskId==='string'&&(/^[a-z0-9]{6,16}-\d{1,10}-\d{1,10}$/.test(input.taskId)||/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.taskId)))e.taskId=input.taskId;
  if(['start','stop','clear','add','resume','pause','mode','listing-mode','listing-rescan','retry-partial','cancel','copy','download'].includes(input.command??''))e.command=input.command;
  if(int(input.httpStatus,599)&&input.httpStatus>=100)e.httpStatus=input.httpStatus;
  if(int(input.waitMs,24*60*60_000))e.waitMs=input.waitMs;
  if(typeof input.item==='string'&&(/^(?:1_)?\d{3,20}$/.test(input.item)||validStoreItem(input.site,input.item)))e.item=input.item;
  if(int(input.tabId,2**31-1))e.tabId=input.tabId;
  for(const key of ['done','total','failed','page'] as const)if(int(input[key],1_000_000))e[key]=input[key];
  if(int(input.durationMs,3600000))e.durationMs=input.durationMs;
  if(input.catalog==='search'||input.catalog==='category'||input.catalog==='store'||input.catalog==='brand')e.catalog=input.catalog;
  if(int(input.discovered,100000))e.discovered=input.discovered;
  if(['4pda','xenforo','chatgpt','claude','gemini','aistudio','deepseek','github','habr','reddit','discourse','generic'].includes(input.adapter??''))e.adapter=input.adapter;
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
/** No URL, title, raw exception, or user content is ever written. */
export function diagnosticSite(adapter?:string):DiagnosticInput['site']{
  switch(adapter){
    case '4pda':return '4PDA';case 'claude':return 'Claude';case 'aistudio':return 'AI Studio';case 'gemini':return 'Gemini';case 'deepseek':return 'DeepSeek';case 'chatgpt':return 'ChatGPT';case 'github':return 'GitHub';
    case 'habr':return 'Habr';case 'reddit':return 'Reddit';case 'discourse':return 'Discourse';
    case 'xenforo':return 'XenForo';case 'generic':return 'Generic';default:return 'Export';
  }
}
export function controlDiagnostic(site:DiagnosticInput['site'],type:string|undefined,ok:boolean|null,tabId?:number,taskId?:string){
  const command=type?.replace(/^fas\/(?:ozon|ali|wb)-/,'') as DiagnosticInput['command'];
  return logDiagnostic({site,stage:'control',code:ok===null?'RUN':ok?'OK':'CONTROL_FAILED',command,tabId,taskId});
}
let queue:Promise<unknown>=Promise.resolve(),pending:DiagnosticEvent[]=[],scheduled:Promise<void>|undefined,writeFailures=0;
const serial=<T>(fn:()=>Promise<T>):Promise<T>=>{const job=queue.then(fn);queue=job.catch(()=>{});return job;};
async function entries():Promise<DiagnosticEvent[]>{
  const raw=(await browser.storage.local.get(KEY))[KEY];
  if(!Array.isArray(raw))return [];
  return raw.slice(-DIAGNOSTIC_LIMIT).flatMap(x=>{
    if(!x||typeof x!=='object'||!int(x.at,Number.MAX_SAFE_INTEGER))return [];
    const e=sanitizeDiagnostic(x,x.at);return e?[e]:[];
  });
}
/** Batch concurrent events into one storage transaction, preserving FIFO order.
 * Reads and clears are queued behind pending writes. Avoid timers that may be
 * discarded by a suspended MV3 background. */
export function logDiagnostic(input:DiagnosticInput):Promise<void>{
  const event=sanitizeDiagnostic(input);
  if(!event)return Promise.resolve();
  pending.push(event);
  if(pending.length>DIAGNOSTIC_LIMIT)pending.shift();
  if(!scheduled){
    scheduled=serial(async()=>{
      const batch=pending;pending=[];scheduled=undefined;
      try{const before=await entries();await browser.storage.local.set({[KEY]:[...before,...batch].slice(-DIAGNOSTIC_LIMIT)});}
      catch{writeFailures+=batch.length;}
    });
  }
  return scheduled;
}
export function readDiagnostics(){
  return serial(async()=>({schemaVersion:2,version:browser.runtime.getManifest().version,exportedAt:new Date().toISOString(),limit:DIAGNOSTIC_LIMIT,writeFailures,events:await entries()}));
}
export function clearDiagnostics(){return serial(async()=>{await browser.storage.local.remove(KEY);writeFailures=0;});}
