import {hasAliDetails,completeAliProduct,type AliProduct,type AliCollectionSummary} from './aliexpress';
import type {AliSession,AliTask} from './aliexpress-session';

export type AliRecordingMeta=Omit<AliSession,'products'|'sellers'|'tasks'>;
export function createAliSummary(s:AliRecordingMeta){
  let discovered=0,productsRead=0,productsComplete=0,productsPartial=0,storesRead=0,pending=0,failed=0,collecting=false;
  return {
    addProduct(p:AliProduct){
      discovered++;
      if(hasAliDetails(p))productsRead++;
      if(completeAliProduct(p))productsComplete++;
      else if(hasAliDetails(p))productsPartial++;
    },
    addTask(t:AliTask){
      if(t.kind==='store'&&t.state==='done')storesRead++;
      if(t.state==='failed')failed++;
      if(t.state==='pending'){
        pending++;
        if(t.kind==='store'||s.includeListing||t.enrich)collecting=true;
      }
    },
    finish():AliCollectionSummary{
      return {discovered,productsRead,productsComplete,productsPartial,storesRead,pending,failed,
        phase:!s.active?'stopped':s.paused?'paused':collecting?'collecting':'waiting',lastError:s.lastError??null};
    },
  };
}
export function summarizeAli(s:AliSession):AliCollectionSummary{
  const summary=createAliSummary(s);
  for(const p of s.products)summary.addProduct(p);
  for(const t of s.tasks??[])summary.addTask(t);
  return summary.finish();
}
