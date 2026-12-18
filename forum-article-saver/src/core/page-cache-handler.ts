import {waitForRecovery} from './recovery-runtime';
import { browser } from 'wxt/browser';
import { PersistentPageCache } from './page-cache-db';
import { authorizePageCacheSender, parsePageCacheRequest } from './page-cache';
export function installPageCache(canClear:(scope:string|undefined,owner?:number)=>Promise<boolean>=async()=>true) {
  const db = new PersistentPageCache();
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    const m=parsePageCacheRequest(raw);
    if (!m) return;
    const run = async () => {
      await waitForRecovery();
      const extension = sender.url?.startsWith(browser.runtime.getURL('/'));
      if (!authorizePageCacheSender(m, sender, browser.runtime.getURL('/'))) throw new Error('Forbidden cache sender');
      switch(m.type) {
        case 'fas/page-cache-list': return db.list(m.scope);
        case 'fas/page-cache-clear':
          if(!await canClear(m.scope,extension?undefined:sender.tab?.id))throw new Error('4PDA: остановите активный экспорт перед очисткой кэша / Stop active export before clearing cache');
          return db.clear(m.scope);
        case 'fas/page-cache-read':
          return db.read(m.scope,m.page);
        case 'fas/page-cache-write': {
          const p=m.snapshot;
          return db.write(p);
        }
      }
    };
    void run().then(value=>reply({ok:true,value}),e=>reply({ok:false,error:String(e?.message??e)}));
    return true;
  });
}
