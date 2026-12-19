import type {StoreContext,StoreFile} from './types';
import {validBrowserId,type BrowserStore} from '../sites/browser-stores';
import {verifyCrx3Identity} from './crx-signature';

const MAX_FILE=128*1024*1024,MAX_META=1024*1024;
export const chromeOrigins=['https://clients2.google.com/*','https://clients2.googleusercontent.com/*'];
export const firefoxOrigins=['https://addons.mozilla.org/*','https://addons.cdn.mozilla.net/*'];
export const edgeOrigins=['https://edge.microsoft.com/*','https://*.dl.delivery.mp.microsoft.com/*'];
const hosts={
  chrome:(u:URL)=>u.hostname==='clients2.google.com'||u.hostname==='clients2.googleusercontent.com',
  firefox:(u:URL)=>u.hostname==='addons.mozilla.org'||u.hostname==='addons.cdn.mozilla.net',
  edge:(u:URL)=>u.hostname==='edge.microsoft.com'||(/^msedgeextensions\.[a-z0-9.-]+\.dl\.delivery\.mp\.microsoft\.com$/.test(u.hostname)),
};
function validUrl(store:BrowserStore,value:string){
  const u=new URL(value);
  if(u.protocol!=='https:'||u.port||u.username||u.password||!hosts[store](u))throw Error('Недопустимый адрес загрузки');
  return u;
}
/** Only fixed official metadata endpoints and provider-scoped package URLs.
 * Fetch must not navigate the tab or invoke the browser installer.
 * Metadata never follows redirects; package requests may follow the official
 * CDN redirect, omit credentials/referrer and validate the final origin.
 * Fetch does not expose intermediate cross-origin redirect locations. */
export function browserPackageFetch(store:BrowserStore,signal:AbortSignal,request=globalThis.fetch):typeof fetch{
  return async(input,init)=>{
    const u=validUrl(store,input instanceof Request?input.url:String(input));
    signal.throwIfAborted();
    const response=await request(u.href,{method:'GET',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:init?.redirect??'error',signal:init?.signal?AbortSignal.any([signal,init.signal]):signal});
    if(response.url)validUrl(store,response.url);
    return response;
  };
}
async function bytes(response:Response,limit:number,signal:AbortSignal,transfer?:StoreContext['transfer']){
  if(!response.ok||response.status===204)throw Error('Файл недоступен в магазине');
  const length=Number(response.headers.get('content-length'))||0;
  if(length>limit||!response.body)throw Error('Недопустимый размер файла');
  const reader=response.body.getReader(),parts:Uint8Array<ArrayBuffer>[]=[];
  let size=0;
  try{
    while(true){
      signal.throwIfAborted();
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>limit)throw Error('Превышен лимит размера файла');
      // Retain original bytes, not a decoded/repacked ZIP.
      parts.push(new Uint8Array(value));
      if(length)transfer?.(size,length);
    }
  }catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
  return new Blob(parts,{type:'application/octet-stream'});
}
export function crxUpdateUrl(store:'chrome'|'edge',id:string,version:string){
  if(!validBrowserId(store,id))throw Error('INVALID_EXTENSION_ID');
  const url=new URL(store==='chrome'?'https://clients2.google.com/service/update2/crx':'https://edge.microsoft.com/extensionwebstorebase/v1/crx');
  url.searchParams.set('response','updatecheck');
  url.searchParams.set('prod','chromiumcrx');
  url.searchParams.set('prodversion',/^\d{1,4}(?:\.\d{1,8}){3}$/.test(version)?version:'143.0.0.0');
  url.searchParams.set('acceptformat','crx3');
  url.searchParams.set('x','id='+id+'&installsource=ondemand&uc');
  return url.href;
}
type PackageInfo={url:string;version?:string;hash?:string;size?:number};
const versionName=(s:unknown)=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,79}$/.test(s)?s:undefined;
function expectedHash(value:unknown){
  if(typeof value!=='string')return undefined;
  const hash=value.replace(/^sha256:/i,'');
  if(/^[a-fA-F0-9]{64}$/.test(hash))return hash.toLowerCase();
  if(/^[A-Za-z0-9+/]{43}=$/.test(hash)){
    const decoded=atob(hash);if(decoded.length===32)return Array.from(decoded,ch=>ch.charCodeAt(0).toString(16).padStart(2,'0')).join('');
  }
  return undefined;
}
export function parseCrxUpdate(store:'chrome'|'edge',id:string,xml:string):PackageInfo{
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Некорректный ответ магазина');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.querySelector('parsererror'))throw Error('Некорректный ответ магазина');
  const app=Array.from(doc.querySelectorAll('app')).find(item=>item.getAttribute('appid')===id);
  const update=app?.querySelector('updatecheck');
  const url=update?.getAttribute('codebase');
  if(!url||!update||update.getAttribute('status')&&update.getAttribute('status')!=='ok')throw Error('Версия недоступна в магазине');
  const hash=update.getAttribute('hash_sha256');
  const parsedHash=expectedHash(hash);
  if(hash&&!parsedHash)throw Error('Некорректная контрольная сумма');
  const size=Number(update.getAttribute('size'))||undefined;
  return {url:validUrl(store,url).href,version:versionName(update.getAttribute('version')),hash:parsedHash,size};
}
export function parseAmoUpdate(id:string,data:unknown):PackageInfo{
  const a=data as {slug?:unknown;current_version?:{version?:unknown;file?:{url?:unknown;hash?:unknown;size?:unknown}}};
  const f=a?.current_version?.file;
  if(a?.slug!==id||typeof f?.url!=='string')throw Error('Версия недоступна в магазине');
  const hash=expectedHash(f.hash);
  if(!hash)throw Error('Нет контрольной суммы XPI');
  return {url:validUrl('firefox',f.url).href,version:versionName(a.current_version?.version),hash,size:typeof f.size==='number'?f.size:undefined};
}
/** Sanity check framing only. Does not verify publisher signatures. */
export async function inspectBrowserPackage(blob:Blob,store:BrowserStore){
  const b=new Uint8Array(await blob.slice(0,12).arrayBuffer());
  let offset=0;
  if(store!=='firefox'){
    if(b.length!==12||b[0]!==67||b[1]!==114||b[2]!==50||b[3]!==52)throw Error('Ответ не является CRX');
    const v=new DataView(b.buffer);
    if(v.getUint32(4,true)!==3)throw Error('Неподдерживаемая версия CRX');
    const n=v.getUint32(8,true);if(n===0||n>1024*1024)throw Error('Повреждён заголовок CRX');
    offset=12+n;
  }
  const zip=new Uint8Array(await blob.slice(offset,offset+4).arrayBuffer());
  if(zip.length!==4||zip[0]!==80||zip[1]!==75||zip[2]!==3||zip[3]!==4||blob.size<offset+22)throw Error('Повреждён архив расширения');
  // Require end-of-central-directory and a consistent bounded ZIP layout.
  const start=Math.max(offset,blob.size-65557),tail=new Uint8Array(await blob.slice(start).arrayBuffer());
  const view=new DataView(tail.buffer);
  for(let i=tail.length-22;i>=0;i--){
    if(view.getUint32(i,true)!==0x06054b50||i+22+view.getUint16(i+20,true)!==tail.length)continue;
    const centralSize=view.getUint32(i+12,true),centralOffset=view.getUint32(i+16,true);
    if(view.getUint16(i+4,true)!==0||view.getUint16(i+6,true)!==0||view.getUint16(i+10,true)===0||offset+centralOffset+centralSize!==start+i)break;
    return;
  }
  throw Error('Повреждён каталог ZIP');
}
const sha256=async(blob:Blob)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
export async function downloadBrowserPackage(store:BrowserStore,id:string,ctx:StoreContext):Promise<StoreFile>{
  if(!validBrowserId(store,id))throw Error('INVALID_EXTENSION_ID');
  ctx.progress('Получение версии');
  const version=/Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1]??'143.0.0.0';
  const endpoint=store==='firefox'?'https://addons.mozilla.org/api/v5/addons/addon/'+encodeURIComponent(id)+'/':crxUpdateUrl(store,id,version);
  const metadata=await (await bytes(await ctx.fetch(endpoint),MAX_META,ctx.signal)).text();
  const info=store==='firefox'?parseAmoUpdate(id,JSON.parse(metadata)):parseCrxUpdate(store,id,metadata);
  if(info.size!==undefined&&(!Number.isSafeInteger(info.size)||info.size<=0||info.size>MAX_FILE))throw Error('Недопустимый размер файла');
  ctx.progress('Загрузка файла');
  const blob=await bytes(await ctx.fetch(info.url,{redirect:'follow'}),MAX_FILE,ctx.signal,ctx.transfer);
  if(info.size!==undefined&&blob.size!==info.size)throw Error('Размер файла не совпадает');
  await inspectBrowserPackage(blob,store);
  const hash=await sha256(blob);
  ctx.signal.throwIfAborted();
  if(info.hash&&hash!==info.hash)throw Error('Контрольная сумма не совпадает');
  if(store!=='firefox'){
    ctx.progress('Проверка подписи CRX3');
    await verifyCrx3Identity(blob,id,ctx.signal);
  }
  ctx.signal.throwIfAborted();
  return {blob,filename:id+(info.version?'-'+info.version:'')+(store==='firefox'?'.xpi':'.crx'),version:info.version,sha256:hash,hashMatched:!!info.hash,identitySignatureVerified:store!=='firefox'?true:undefined};
}
export const downloadChrome=(id:string,ctx:StoreContext)=>downloadBrowserPackage('chrome',id,ctx);
export const downloadFirefox=(id:string,ctx:StoreContext)=>downloadBrowserPackage('firefox',id,ctx);
export const downloadEdge=(id:string,ctx:StoreContext)=>downloadBrowserPackage('edge',id,ctx);
