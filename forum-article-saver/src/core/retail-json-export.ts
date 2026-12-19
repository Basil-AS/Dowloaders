import type {UaeMarketId,UaePageCapture,UaeProduct} from './uae-marketplaces';
import type {UaeSession,UaeTask} from './uae-session-model';
import {RETAIL_FIELDS,YANDEX_FIELDS,DIGITAL_FIELDS,withCommerceQuality} from './commerce-quality';
import {currencyCode,moscowDate,ratesMatchCaptureDay,rubleEquivalent,validExchangeRates,type ExchangeRates} from './exchange-rates';

export function retailFields(market:UaeMarketId){return market==='yandexmarket'?YANDEX_FIELDS:market==='ggsel'||market==='plati'?DIGITAL_FIELDS:RETAIL_FIELDS;}

export type RetailRecordingMeta=Omit<UaeSession,'products'|'tasks'>;
export interface RetailTaskSummary {
  pending:number;
  completed:number;
  errors:{url:string;error?:string}[];
}
export const emptyRetailTaskSummary=():RetailTaskSummary=>({pending:0,completed:0,errors:[]});
export function addRetailTask(summary:RetailTaskSummary,task:Pick<UaeTask,'state'|'url'|'error'>){
  if(task.state==='pending')summary.pending++;
  else if(task.state==='done')summary.completed++;
  else if(task.state==='failed')summary.errors.push({url:task.url,error:task.error});
}
export function retailRecordingHeader(session:RetailRecordingMeta,shop:string,count:number,summary:RetailTaskSummary){
  return {schemaVersion:1,market:session.market,shop,collection:{
    startedAt:session.startedAt,stoppedAt:session.stoppedAt,mode:session.mode,active:session.active,paused:session.paused,listingEnabled:session.listingEnabled!==false,
    discovered:count,pending:summary.pending,completed:summary.completed,failed:summary.errors.length,errors:summary.errors}};
}
export function retailCurrencyConversion(rates:ExchangeRates|null|undefined,currencies?:readonly string[]){
  const date=moscowDate(),valid=rates&&validExchangeRates(rates,date)?rates:null;
  if(!valid)return undefined;
  const codes=[...new Set((currencies??Object.keys(valid.rates)).filter(code=>currencyCode(code)&&code!=='RUB'&&valid.rates[code]!=null))];
  if(!codes.length)return undefined;
  return {basis:'indicative',target:'RUB',source:valid.source,...(valid.provider?{provider:valid.provider}:{}),effectiveDate:valid.effectiveDate,requestDate:valid.requestDate,fetchedAt:valid.fetchedAt,...(valid.cached?{cached:true}:{}),rates:Object.fromEntries(codes.map(code=>[code,valid.rates[code]]))};
}
export function retailProject(market:UaeMarketId,rates?:ExchangeRates|null){
  const fields=retailFields(market);
  const valid=rates&&validExchangeRates(rates,moscowDate())?rates:null;
  return (p:UaeProduct)=>{
    const row=withCommerceQuality(p,fields),code=currencyCode(p.currency);
    const equivalent=valid&&p.price!=null&&p.priceBasis!=='range_minimum'?rubleEquivalent(p.price,code,valid):null;
    return equivalent==null?row:{...row,priceInRUBIndicative:equivalent};
  };
}
/** Preserve the page and recording envelopes used by existing JSON readers. */
export function retailJsonSpec(page:UaePageCapture,session?:UaeSession,rates?:ExchangeRates|null){
  rates=ratesMatchCaptureDay(rates,...(session?[session.startedAt,...(session.stoppedAt?[session.stoppedAt]:[])]:[page.observedAt]))?rates:null;
  const {products,...pageHeader}=page;
  let header:Record<string,unknown>=pageHeader;
  if(session){
    const summary=emptyRetailTaskSummary();
    for(const task of session.tasks)addRetailTask(summary,task);
    header=retailRecordingHeader(session,page.shop,session.products.length,summary);
  }
  const date=moscowDate(),valid=rates&&validExchangeRates(rates,date)?rates:null;
  const currencies=[...new Set(products.flatMap(p=>{
    const code=currencyCode(p.currency);
    return p.price!=null&&p.priceBasis!=='range_minimum'&&code&&code!=='RUB'&&valid?.rates[code]!=null?[code]:[];
  }))];
  const conversion=retailCurrencyConversion(valid,currencies);
  if(conversion)header={...header,currencyConversion:conversion};
  return {header,rows:products,project:retailProject(page.market,valid)};
}
