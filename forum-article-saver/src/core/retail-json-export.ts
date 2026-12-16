import type {UaeMarketId,UaePageCapture,UaeProduct} from './uae-marketplaces';
import type {UaeSession,UaeTask} from './uae-session-model';
import {RETAIL_FIELDS,YANDEX_FIELDS,DIGITAL_FIELDS,withCommerceQuality} from './commerce-quality';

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
export function retailProject(market:UaeMarketId){
  const fields=retailFields(market);
  return (p:UaeProduct)=>withCommerceQuality(p,fields);
}
/** Preserve the page and recording envelopes used by existing JSON readers. */
export function retailJsonSpec(page:UaePageCapture,session?:UaeSession){
  const {products,...pageHeader}=page;
  let header:Record<string,unknown>=pageHeader;
  if(session){
    const summary=emptyRetailTaskSummary();
    for(const task of session.tasks)addRetailTask(summary,task);
    header=retailRecordingHeader(session,page.shop,session.products.length,summary);
  }
  return {header,rows:products,project:retailProject(page.market)};
}
