import {waitForRecovery} from './recovery-runtime';
import { browser } from 'wxt/browser';
import { PersistentPageCache } from './page-cache-db';
import { PAGE_MAX_BYTES, scopeMatchesUrl, type PageCacheRequest } from './page-cache';
export function installPageCache(canClear:(scope:string|undefined,owner?:number)=>Promise<boolean>=async()=>true) {
  const db = new PersistentPageCache();
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    const m=raw as PageCacheRequest;
    if (!m || !['fas/page-cache-list','fas/page-cache-read','fas/page-cache-write','fas/page-cache-clear'].includes(m.type)) return;
    const run = async () => {
      await waitForRecovery();
      const extension = sender.url?.startsWith(browser.runtime.getURL('/'));
      const scope = m.type==='fas/page-cache-write' ? m.snapshot?.scope : m.scope;
      if (!extension) {
        if (sender.frameId!==0 || !sender.tab || !sender.url || !scope || !scopeMatchesUrl(scope,new URL(sender.url))) throw new Error('Forbidden cache scope');
      }
      switch(m.type) {
        case 'fas/page-cache-list': return db.list(m.scope);
        case 'fas/page-cache-clear':
          if(!await canClear(m.scope,extension?undefined:sender.tab?.id))throw new Error('4PDA: остановите активный экспорт перед очисткой кэша / Stop active export before clearing cache');
          return db.clear(m.scope);
        case 'fas/page-cache-read':
          if(!Number.isSafeInteger(m.page)||m.page<0) throw new Error('Invalid page');
          return db.read(m.scope,m.page);
        case 'fas/page-cache-write': {
          const p=m.snapshot;
          if (!p || typeof p.html!=='string' || p.html.length>PAGE_MAX_BYTES || typeof p.title!=='string' || p.title.length>500 ||
              !Number.isSafeInteger(p.page)||p.page<0||!Number.isFinite(p.fetchedAt)||!Array.isArray(p.ids)||p.ids.length<1||p.ids.length>500||
              p.ids.some(id=>typeof id!=='string'||!/^\d+$/.test(id))) throw new Error('Invalid snapshot');
          return db.write(p);
        }
      }
    };
    void run().then(value=>reply({ok:true,value}),e=>reply({ok:false,error:String(e?.message??e)}));
    return true;
  });
}
