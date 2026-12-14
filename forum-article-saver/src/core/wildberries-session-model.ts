import type {WbSession} from './wildberries-session';

/** JSON-safe queue summary: no browser tab IDs, private state or storage calls. */
export function summarizeWb(s:WbSession){
  return {discovered:s.products.length,productsRead:s.products.filter(p=>p.source==='product').length,
    expanded:s.products.filter(p=>p.detailsLevel==='expanded').length,storesRead:s.sellers.filter(p=>p.source==='store').length,
    pending:s.tasks.filter(t=>t.state==='pending').length,failed:s.tasks.filter(t=>t.state==='failed').length,
    phase:!s.active?'stopped':s.paused?'paused':s.tasks.some(t=>t.state==='pending')?'collecting':'waiting',lastError:s.lastError,
    sessionId:s.id,startedAt:s.startedAt,stoppedAt:s.stoppedAt,active:s.active,paused:s.paused,
    taskCount:s.tasks.length,completed:s.tasks.filter(t=>t.state==='done').length,
    pendingTasks:s.tasks.filter(t=>t.state==='pending').map(({url,kind})=>({url,kind})),
    failedTasks:s.tasks.filter(t=>t.state==='failed').map(({url,kind,error})=>({url,kind,error:error??null}))};
}
