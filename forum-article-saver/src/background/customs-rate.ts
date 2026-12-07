import { browser } from 'wxt/browser';
import { CBR_DAILY, CBR_MIRROR, moscowDate, parseCbrRate, parseCbrMirrorRate, validRate, type CustomsRate } from '../core/customs';

const KEY='customs:cbr-rate';
let inflight:Promise<CustomsRate|null>|null=null;
let failedUntil=0,lastAttempt=0;

async function boundedText(url:string,fetcher:typeof fetch,encoding:string,timeout:number):Promise<string|null>{
  try{
    const res=await fetcher(url,{credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(timeout)});
    if(!res.ok||!res.body)return null;
    const reader=res.body.getReader(),decoder=new TextDecoder(encoding);
    let text='',size=0;
    try{
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>256000){await reader.cancel();return null;}
        text+=decoder.decode(value,{stream:true});
      }
      return text+decoder.decode();
    }finally{reader.releaseLock();}
  }catch{return null;}
}

/** Official dated XML remains authoritative; mirror is data-only fallback. */
export async function fetchCbrRate(fetcher:typeof fetch=fetch,at=Date.now()):Promise<CustomsRate|null>{
  const date=moscowDate(at);
  const url=CBR_DAILY+'?date_req='+encodeURIComponent(date.split('-').reverse().join('/'));
  const xml=await boundedText(url,fetcher,'windows-1251',4500);
  return xml?parseCbrRate(xml,date,at):null;
}
export async function fetchCustomsRate(fetcher:typeof fetch=fetch,at=Date.now()):Promise<CustomsRate|null>{
  const direct=await fetchCbrRate(fetcher,at);
  if(direct)return direct;
  const raw=await boundedText(CBR_MIRROR,fetcher,'utf-8',5000);
  return raw?parseCbrMirrorRate(raw,moscowDate(at),at):null;
}

/** Shared daily cache; explicit refresh retries failures without waiting five
 * minutes, but concurrent consumers share the same request and clicks are paced. */
export async function getCbrRate(force=false):Promise<CustomsRate|null>{
  const now=Date.now(),date=moscowDate(now);
  let cached:CustomsRate|null=null;
  try{
    const saved=(await browser.storage.local.get(KEY))[KEY] as CustomsRate|undefined;
    if(validRate(saved,date))cached=saved;
  }catch{/* best effort cache */}
  if(!force&&cached)return cached;
  if(inflight){const rate=await inflight;return validRate(rate,date)?rate:cached;}
  if((!force&&failedUntil>now)||(lastAttempt&&now-lastAttempt<10000))return cached;
  lastAttempt=now;
  inflight=(async()=>{
    const rate=await fetchCustomsRate();
    if(rate){
      failedUntil=0;
      try{await browser.storage.local.set({[KEY]:rate});}catch{/* best effort */}
    }else failedUntil=Date.now()+5*60000;
    return rate;
  })().finally(()=>{inflight=null;});
  const result=await inflight;
  return validRate(result,date)?result:cached;
}
