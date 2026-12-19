/** Dated reference rates. Every value is RUB per one currency unit. */
export interface ExchangeRates{
  rates:Record<string,number>;
  effectiveDate:string;
  requestDate:string;
  fetchedAt:number;
  source:'cbr'|'frankfurter'|'exchange-rate-api';
  cached?:boolean;
  provider?:'cbr-xml-daily';
}
export const CBR_HOST='https://www.cbr.ru/*';
export const CBR_DAILY='https://www.cbr.ru/scripts/XML_daily.asp';
export const CBR_MIRROR='https://www.cbr-xml-daily.ru/daily_json.js';
export const FX_CACHE_KEY='fx:cbr-rates';
export function moscowDate(at=Date.now()):string{
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(at));
  const get=(kind:string)=>parts.find(p=>p.type===kind)?.value;
  return get('year')+'-'+get('month')+'-'+get('day');
}
export function validRateDate(value:unknown):value is string{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const at=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(at)&&new Date(at).toISOString().slice(0,10)===value;
}
export function currencyCode(value:unknown):string|null{
  return typeof value==='string'&&/^[A-Z]{3}$/.test(value.trim().toUpperCase())?value.trim().toUpperCase():null;
}
const rateValue=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=1e7;
function normalizeRate(value:unknown,nominal:unknown):number|null{
  if(typeof nominal!=='number'||!Number.isSafeInteger(nominal)||nominal<1||nominal>1e8||typeof value!=='number')return null;
  const rate=value/nominal;return rateValue(rate)?rate:null;
}
export function validExchangeRates(table:unknown,date:string):table is ExchangeRates{
  if(!table||typeof table!=='object')return false;
  const t=table as ExchangeRates;
  if((t.source!=='cbr'&&t.source!=='frankfurter'&&t.source!=='exchange-rate-api')||(t.provider!==undefined&&(t.source!=='cbr'||t.provider!=='cbr-xml-daily'))||t.requestDate!==date||!validRateDate(date)||
    !validRateDate(t.effectiveDate)||t.effectiveDate>date||Date.parse(date)-Date.parse(t.effectiveDate)>(t.cached?7:t.source==='cbr'?16:4)*86400000||
    !Number.isFinite(t.fetchedAt)||!t.rates||typeof t.rates!=='object'||Array.isArray(t.rates))return false;
  const entries=Object.entries(t.rates);
  return entries.length>0&&entries.length<=200&&entries.every(([k,v])=>currencyCode(k)===k&&k!=='RUB'&&rateValue(v));
}
/** A current preview rate may decorate a capture only when its timestamps
 * fall on the rate's request day. Never attach today's FX rate to old data. */
export function ratesMatchCaptureDay(table:ExchangeRates|null|undefined,...timestamps:string[]):table is ExchangeRates{
  const today=moscowDate();
  return !!table&&validExchangeRates(table,today)&&timestamps.length>0&&timestamps.every(value=>{
    const at=Date.parse(value);
    return Number.isFinite(at)&&moscowDate(at)===table.requestDate;
  });
}
export function parseExchangeXml(xml:string,requestDate:string,fetchedAt=Date.now()):ExchangeRates|null{
  if(xml.length>256000||/<!DOCTYPE|<!ENTITY/i.test(xml))return null;
  const date=xml.match(/<ValCurs\b[^>]*\bDate=["'](\d{2})\.(\d{2})\.(\d{4})["']/i);
  if(!date)return null;
  const rates:Record<string,number>={},seen=new Set<string>();
  for(const [,body] of xml.matchAll(/<Valute\b[^>]*>([\s\S]*?)<\/Valute>/gi)){
    const code=currencyCode(body?.match(/<CharCode>\s*([A-Z]{3})\s*<\/CharCode>/i)?.[1]);
    if(!code||code==='RUB')continue;
    if(seen.has(code)){delete rates[code];continue;}
    seen.add(code);
    const nominal=Number(body?.match(/<Nominal>\s*(\d+)\s*<\/Nominal>/i)?.[1]);
    const raw=body?.match(/<Value>\s*(\d+(?:[,.]\d+)?)\s*<\/Value>/i)?.[1];
    const value=raw?normalizeRate(Number(raw.replace(',','.')),nominal):null;
    if(value!=null)rates[code]=value;
  }
  const table:ExchangeRates={rates,effectiveDate:date[3]+'-'+date[2]+'-'+date[1],requestDate,fetchedAt,source:'cbr'};
  return validExchangeRates(table,requestDate)?table:null;
}
export function parseExchangeMirror(raw:string,requestDate:string,fetchedAt=Date.now()):ExchangeRates|null{
  if(raw.length>256000||!validRateDate(requestDate))return null;
  try{
    const data=JSON.parse(raw);
    const dateOf=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(v)&&Number.isFinite(Date.parse(v))&&validRateDate(v.slice(0,10))?v.slice(0,10):null;
    const date=dateOf(data?.Date),previous=dateOf(data?.PreviousDate),stamp=Date.parse(data?.Timestamp??'');
    if(!date||!Number.isFinite(stamp)||stamp>fetchedAt+3600000||fetchedAt-stamp>48*3600000||!data?.Valute||typeof data.Valute!=='object')return null;
    const future=date>requestDate;
    if(future&&(Date.parse(date)-Date.parse(requestDate)>86400000||!previous||previous>requestDate))return null;
    const rates:Record<string,number>={};
    for(const [key,rawEntry] of Object.entries(data.Valute)){
      if(!rawEntry||typeof rawEntry!=='object')continue;
      const e=rawEntry as {CharCode?:unknown;Nominal?:unknown;Value?:unknown;Previous?:unknown};
      const code=currencyCode(key);
      if(!code||code==='RUB'||e.CharCode!==code)continue;
      // Previous nominal is not supplied. Match the conservative EUR rule
      // for all currencies: do not infer a previous value for multi-unit quotes.
      if(future&&e.Nominal!==1)continue;
      const value=normalizeRate(future?e.Previous:e.Value,e.Nominal);
      if(value!=null)rates[code]=value;
    }
    const table:ExchangeRates={rates,effectiveDate:future?previous!:date,requestDate,fetchedAt,source:'cbr',provider:'cbr-xml-daily'};
    return validExchangeRates(table,requestDate)?table:null;
  }catch{return null;}
}
export function rubleEquivalent(amount:unknown,currency:unknown,table:ExchangeRates|null|undefined,date=moscowDate()):number|null{
  const code=currencyCode(currency);
  if(typeof amount!=='number'||!Number.isFinite(amount)||amount<0||amount>1e10||!code||code==='RUB'||!validExchangeRates(table,date))return null;
  const rate=table.rates[code];
  if(!rateValue(rate))return null;
  const value=amount*rate;
  return Number.isFinite(value)&&value<=1e15?Math.round(value*100)/100:null;
}

/** Indicative tables are quoted against RUB. Never attach a newer date to a
 * different row or treat an unrecognized result envelope as a price. */
export function parsePreviewTable(raw:string,source:'frankfurter'|'exchange-rate-api',at=Date.now()):ExchangeRates|null{
  if(raw.length>256000)return null;
  const requestDate=moscowDate(at),rates:Record<string,number>={};
  let effectiveDate='';
  try{
    const data=JSON.parse(raw);
    if(source==='frankfurter'){
      if(!Array.isArray(data)||data.length>500)return null;
      for(const row of data){
        if(row?.base==='RUB'&&validRateDate(row.date)&&row.date<=requestDate&&row.date>effectiveDate&&rateValue(row.rate))effectiveDate=row.date;
      }
      for(const row of data){
        if(row?.base!=='RUB'||!validRateDate(row.date)||row.date>requestDate||!rateValue(row.rate))continue;
        const code=currencyCode(row.quote);
        if(!code||code==='RUB')continue;
        if(row.date!==effectiveDate)continue;
        if(code in rates)return null;
        rates[code]=1/row.rate;
      }
    }else{
      if(data?.result!=='success'||data.base_code!=='RUB'||data.rates?.RUB!==1||!Number.isSafeInteger(data.time_last_update_unix))return null;
      const stamp=data.time_last_update_unix*1000;
      if(stamp>at+3600000||at-stamp>48*3600000)return null;
      effectiveDate=new Date(stamp).toISOString().slice(0,10);
      for(const [code,value] of Object.entries(data.rates)){
        if(code!=='RUB'&&currencyCode(code)===code&&rateValue(value))rates[code]=1/value;
      }
    }
    const table={source,requestDate,effectiveDate,rates,fetchedAt:at};
    return validExchangeRates(table,requestDate)?table:null;
  }catch{return null;}
}
