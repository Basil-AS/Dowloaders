import type {WbSession,WbTask} from './wildberries-session';
import type {WbProduct,WbSeller} from './wildberries';

/** JSON-safe queue summary: no browser tab IDs, private state or storage calls.
 * Used by both full-snapshot and paged exports. */
export type WbRecordingMeta=Omit<WbSession,'products'|'sellers'|'tasks'>;
export function createWbSummary(s:WbRecordingMeta){
  let discovered=0,productsRead=0,expanded=0,storesRead=0,taskCount=0,completed=0;
  const pendingTasks:Pick<WbTask,'url'|'kind'>[]=[];
  const failedTasks:(Pick<WbTask,'url'|'kind'>&{error:string|null})[]=[];
  return {
    addProduct(p:WbProduct){
      discovered++;if(p.source==='product')productsRead++;
      if(p.detailsLevel==='expanded')expanded++;
    },
    addSeller(p:WbSeller){if(p.source==='store')storesRead++;},
    addTask(t:WbTask){
      taskCount++;
      if(t.state==='done')completed++;
      else if(t.state==='pending')pendingTasks.push({url:t.url,kind:t.kind});
      else if(t.state==='failed')failedTasks.push({url:t.url,kind:t.kind,error:t.error??null});
    },
    finish(){
      return {discovered,productsRead,expanded,storesRead,pending:pendingTasks.length,failed:failedTasks.length,
        phase:!s.active?'stopped':s.paused?'paused':pendingTasks.length?'collecting':'waiting',lastError:s.lastError,
        sessionId:s.id,startedAt:s.startedAt,stoppedAt:s.stoppedAt,active:s.active,paused:s.paused,
        taskCount,completed,pendingTasks,failedTasks};
    },
  };
}
export function summarizeWb(s:WbSession){
  const summary=createWbSummary(s);
  for(const p of s.products)summary.addProduct(p);
  for(const seller of s.sellers)summary.addSeller(seller);
  for(const task of s.tasks)summary.addTask(task);
  return summary.finish();
}
