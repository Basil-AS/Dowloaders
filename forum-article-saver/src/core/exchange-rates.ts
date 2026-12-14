/** Dated CBR reference rates. Every value is RUB per one currency unit. */
export interface ExchangeRates{
  rates:Record<string,number>;
  effectiveDate:string;
  requestDate:string;
  fetchedAt:number;
  source:'cbr';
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
  if(t.source!=='cbr'||(t.provider!==undefined&&t.provider!=='cbr-xml-daily')||t.requestDate!==date||!validRateDate(date)||
    !validRateDate(t.effectiveDate)||t.effectiveDate>date||Date.parse(date)-Date.parse(t.effectiveDate)>16*86400000||
    !Number.isFinite(t.fetchedAt)||!t.rates||typeof t.rates!=='object'||Array.isArray(t.rates))return false;
  const entries=Object.entries(t.rates);
  return entries.length>0&&entries.length<=200&&entries.every(([k,v])=>currencyCode(k)===k&&k!=='RUB'&&rateValue(v));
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
