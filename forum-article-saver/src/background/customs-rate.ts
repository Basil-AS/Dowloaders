import { browser } from 'wxt/browser';
import { customsRateFromTable,validRate,type CustomsRate } from '../core/customs';
import { CBR_DAILY,CBR_MIRROR,FX_CACHE_KEY,moscowDate,parseExchangeXml,parseExchangeMirror,validExchangeRates,type ExchangeRates } from '../core/exchange-rates';

const KEY='customs:cbr-rate';
let inflight:Promise<ExchangeRates|null>|null=null;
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
export async function fetchCbrTable(fetcher:typeof fetch=fetch,at=Date.now()):Promise<ExchangeRates|null>{
  const date=moscowDate(at);
  const url=CBR_DAILY+'?date_req='+encodeURIComponent(date.split('-').reverse().join('/'));
  const xml=await boundedText(url,fetcher,'windows-1251',4500);
  return xml?parseExchangeXml(xml,date,at):null;
}
export async function fetchExchangeRates(fetcher:typeof fetch=fetch,at=Date.now()):Promise<ExchangeRates|null>{
  const direct=await fetchCbrTable(fetcher,at);
  if(direct)return direct;
  const raw=await boundedText(CBR_MIRROR,fetcher,'utf-8',5000);
  return raw?parseExchangeMirror(raw,moscowDate(at),at):null;
}
export async function fetchCbrRate(fetcher:typeof fetch=fetch,at=Date.now()):Promise<CustomsRate|null>{
  return customsRateFromTable(await fetchCbrTable(fetcher,at));
}
export async function fetchCustomsRate(fetcher:typeof fetch=fetch,at=Date.now()):Promise<CustomsRate|null>{
  return customsRateFromTable(await fetchExchangeRates(fetcher,at));
}
/** One daily cache and in-flight request shared by every currency preview
 * and the existing customs/price-monitoring EUR calculation. */
export async function getExchangeRates(force=false):Promise<ExchangeRates|null>{
  const now=Date.now(),date=moscowDate(now);
  let cached:ExchangeRates|null=null;
  try{
    const saved=(await browser.storage.local.get(FX_CACHE_KEY))[FX_CACHE_KEY];
    if(validExchangeRates(saved,date))cached=saved;
  }catch{/* best effort cache */}
  if(!force&&cached)return cached;
  if(inflight){const table=await inflight;return validExchangeRates(table,date)?table:cached;}
  if((!force&&failedUntil>now)||(lastAttempt&&now-lastAttempt<10000))return cached;
  lastAttempt=now;
  inflight=(async()=>{
    const table=await fetchExchangeRates();
    if(table){
      failedUntil=0;
      const eur=customsRateFromTable(table);
      try{await browser.storage.local.set({[FX_CACHE_KEY]:table,...(eur?{[KEY]:eur}:{})});}catch{/* best effort cache */}
    }else failedUntil=Date.now()+5*60000;
    return table;
  })().finally(()=>{inflight=null;});
  const result=await inflight;
  return validExchangeRates(result,date)?result:cached;
}
export async function getCbrRate(force=false):Promise<CustomsRate|null>{
  const table=await getExchangeRates(force);
  const eur=customsRateFromTable(table);
  if(eur)return eur;
  // Older installations retain their same-day EUR cache on network failure.
  try{
    const saved=(await browser.storage.local.get(KEY))[KEY] as CustomsRate|undefined;
    return validRate(saved,moscowDate())?saved:null;
  }catch{return null;}
}
