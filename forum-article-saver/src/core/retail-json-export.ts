import type {UaeMarketId,UaePageCapture,UaeProduct} from './uae-marketplaces';
import type {UaeSession} from './uae-session-model';
import {RETAIL_FIELDS,YANDEX_FIELDS,DIGITAL_FIELDS,withCommerceQuality} from './commerce-quality';

export function retailFields(market:UaeMarketId){return market==='yandexmarket'?YANDEX_FIELDS:market==='ggsel'||market==='plati'?DIGITAL_FIELDS:RETAIL_FIELDS;}
/** Preserve the page and recording envelopes used by existing JSON readers. */
export function retailJsonSpec(page:UaePageCapture,session?:UaeSession){
  const {products,...pageHeader}=page;
  const fields=retailFields(page.market);
  let header:Record<string,unknown>=pageHeader;
  if(session){
    const errors:{url:string;error?:string}[]=[];
    let pending=0,completed=0;
    for(const task of session.tasks){
      if(task.state==='pending')pending++;else if(task.state==='done')completed++;else if(task.state==='failed')errors.push({url:task.url,error:task.error});
    }
    header={schemaVersion:1,market:page.market,shop:page.shop,collection:{
      startedAt:session.startedAt,stoppedAt:session.stoppedAt,active:session.active,paused:session.paused,listingEnabled:session.listingEnabled!==false,
      ...(page.market==='lavka'?{mode:session.mode??'auto'}:{}),
      discovered:session.products.length,pending,completed,failed:errors.length,errors}};
  }
  return {header,rows:products,project:(p:UaeProduct)=>withCommerceQuality(p,fields)};
}
