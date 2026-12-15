import { browser } from 'wxt/browser';
import { customsRateFromTable,validRate,type CustomsRate } from '../core/customs';
import { CBR_DAILY,CBR_MIRROR,FX_CACHE_KEY,currencyCode,parsePreviewTable,moscowDate,parseExchangeXml,parseExchangeMirror,validExchangeRates,type ExchangeRates } from '../core/exchange-rates';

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
async function getOfficialRates(force=false):Promise<ExchangeRates|null>{
  const now=Date.now(),date=moscowDate(now);
  let cached:ExchangeRates|null=null;
  try{
    const saved=(await browser.storage.local.get(FX_CACHE_KEY))[FX_CACHE_KEY];
    if(validExchangeRates(saved,date)&&saved.source==='cbr'&&!saved.cached&&saved.fetchedAt<=now+3600000&&saved.fetchedAt>=now-86400000)cached=saved;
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
  const table=await getOfficialRates(force);
  const eur=customsRateFromTable(table);
  if(eur)return eur;
  // Older installations retain their same-day EUR cache on network failure.
  try{
    const saved=(await browser.storage.local.get(KEY))[KEY] as CustomsRate|undefined;
    return validRate(saved,moscowDate())?saved:null;
  }catch{return null;}
}

const PREVIEW_CACHE='fx:preview-rates';
let previewFlight:Promise<ExchangeRates|null>|null=null,previewRetry=0;

function usable(t:ExchangeRates|null,needed:string[],day:string):boolean{
  if(!t||Date.parse(day)-Date.parse(t.effectiveDate)>7*86400000)return false;
  const {AED,USD}=t.rates;
  // Detect inverted or mis-scaled AED quotes against the dollar peg.
  if(needed.includes('AED')&&USD&&AED&&Math.abs(USD/AED-3.6725)>0.15)return false;
  return needed.every(code=>t.rates[code]!=null);
}

export async function fetchPreviewFallback(needed:string[],retryMirror:boolean,fetcher:typeof fetch=fetch,at=Date.now()):Promise<ExchangeRates|null>{
  const day=moscowDate(at);
  if(retryMirror){
    const raw=await boundedText(CBR_MIRROR,fetcher,'utf-8',3000);
    const mirror=raw?parseExchangeMirror(raw,day,at):null;
    if(usable(mirror,needed,day))return mirror;
  }
  for(const [source,url] of [
    ['frankfurter','https://api.frankfurter.dev/v2/rates?base=RUB'],
    ['exchange-rate-api','https://open.er-api.com/v6/latest/RUB'],
  ] as const){
    const raw=await boundedText(url,fetcher,'utf-8',3000);
    const table=raw?parsePreviewTable(raw,source,at):null;
    if(usable(table,needed,day))return table;
  }
  return null;
}

/** Never write indicative values to the official cache, even when EUR is present. */
export async function getExchangeRates(force=false,currencies:unknown=['AED']):Promise<ExchangeRates|null>{
  const needed=Array.isArray(currencies)?currencies.slice(0,20).map(currencyCode).filter((c):c is string=>!!c&&c!=='RUB'):[];
  if(!needed.length)return null;
  const at=Date.now(),day=moscowDate(at);
  let stale:ExchangeRates|null=null;
  try{
    const cache=await browser.storage.local.get([FX_CACHE_KEY,PREVIEW_CACHE]);
    for(const key of [FX_CACHE_KEY,PREVIEW_CACHE]){
      const table=cache[key] as ExchangeRates|undefined;
      if(!table||!validExchangeRates(table,table.requestDate)||table.requestDate>day||table.cached||
        table.fetchedAt>at+3600000||at-table.fetchedAt>7*86400000||!usable(table,needed,day))continue;
      if(!force&&table.requestDate===day&&at-table.fetchedAt<86400000)return table;
      if(!stale||stale.effectiveDate<table.effectiveDate)stale={...table,requestDate:day,cached:true};
    }
  }catch{/* Storage is optional for the preview. */}
  const official=await getOfficialRates(force);
  if(usable(official,needed,day))return official;
  if(!previewFlight&&(force||at>=previewRetry)){
    previewFlight=fetchPreviewFallback(needed,!!official&&!official.provider).then(async table=>{
      if(table){
        try{await browser.storage.local.set({[PREVIEW_CACHE]:table});}catch{/* best effort */}
      }else previewRetry=Date.now()+5*60000;
      return table;
    }).finally(()=>{previewFlight=null;});
  }
  const fallback=await previewFlight;
  return usable(fallback,needed,day)?fallback:stale;
}
