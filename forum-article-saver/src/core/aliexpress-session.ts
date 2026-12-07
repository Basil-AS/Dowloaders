import { browser } from 'wxt/browser';
import { aliKind, aliPageKey, aliProductId, aliStoreId, mergeAliProducts, mergeAliSellers,
  type AliCapture, type AliProduct, type AliSeller } from './aliexpress';
import { readAliTab } from './pipeline';
export interface AliSession {
  id:string;active:boolean;startedAt:string;stoppedAt:string|null;includeListing:boolean;
  products:AliProduct[];sellers:AliSeller[];
}
export async function getAliSession():Promise<AliSession|null>{
  const r=await browser.storage.local.get('aliSession');return (r.aliSession as AliSession|undefined)??null;
}
export function installAliRecording(refreshBadge:(tabId?:number)=>Promise<void>){
  let queue:Promise<unknown>=Promise.resolve();
  const serialize=<T>(fn:()=>Promise<T>):Promise<T>=>{
    const job=queue.then(fn);queue=job.catch(()=>{});return job;
  };
  const write=(s:AliSession)=>browser.storage.local.set({aliSession:s});
  const jobs=new Map<string,Promise<void>>();
  let stopping=false;
  const put=(sessionId:string,c:AliCapture,sourceUrl:string,tabId?:number)=>serialize(async()=>{
    const s=await getAliSession();
    const kind=aliKind(sourceUrl);
    if(!s?.active||s.id!==sessionId||!kind||c.kind!==kind||c.pageKey!==aliPageKey(sourceUrl))return false;
    if(!Array.isArray(c.products)||!Array.isArray(c.sellers))return false;
    const products=c.products.slice(0,2000).filter(p=>
      typeof p?.id==='string'&&aliProductId(p.url)===p.id&&
      (kind==='product'?p.source==='product'&&p.id===aliProductId(sourceUrl):
        s.includeListing&&p.source==='listing'&&(kind!=='store'||p.storeId===aliStoreId(sourceUrl))));
    const sellers=c.sellers.slice(0,1).filter(x=>x&&aliStoreId(x.url)===x.storeId&&
      (kind==='store'?x.storeId===aliStoreId(sourceUrl):kind==='product'&&products.some(p=>p.storeId===x.storeId)));
    if(products.length||sellers.length){
      await write({...s,products:mergeAliProducts(s.products,products),sellers:mergeAliSellers(s.sellers,sellers)});
      await refreshBadge(tabId).catch(()=>{});
    }
    return true;
  });
  const capture=async(tabId:number|undefined,force=false)=>{
    if(tabId==null||stopping&&!force)return;
    const s=await getAliSession();if(!s?.active)return;
    const tab=await browser.tabs.get(tabId).catch(()=>undefined);
    const url=tab?.url??tab?.pendingUrl;
    const key=aliPageKey(url);
    if(!url||!key||(!force&&tab?.status==='loading'))return;
    if(aliKind(url)==='listing'&&!s.includeListing)return;
    const jobKey=s.id+':'+tabId+':'+key;
    const old=jobs.get(jobKey);if(old)return old;
    const job=(async()=>{
      try{
        const data=await readAliTab(tabId,s.includeListing,s.id);
        const current=await browser.tabs.get(tabId).catch(()=>undefined);
        if(data&&aliPageKey(current?.url)===key)await put(s.id,data,current!.url!,tabId);
      }catch{/* Page closed, blocked, or permission missing. Manual refresh remains available. */}
    })();
    jobs.set(jobKey,job);
    try{await job;}finally{jobs.delete(jobKey);}
  };
  browser.tabs.onUpdated.addListener((id,change,tab)=>{
    if(change.status==='complete'||change.url&&tab.status==='complete')void capture(id).catch(()=>{});
  });
  browser.tabs.onActivated.addListener(info=>{void capture(info.tabId).catch(()=>{});});
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    if(!raw||typeof raw!=='object')return;
    const m=raw as {type?:string;sessionId?:string;capture?:AliCapture;tabId?:number;replace?:boolean;includeListing?:boolean};
    if(m.type==='fas/ali-observed'){
      const id=sender.tab?.id;const url=sender.url;
      if(id==null||sender.frameId!==0||!url||!m.sessionId||!m.capture||!aliKind(url)){reply(false);return;}
      void browser.tabs.get(id).then(tab=>{
        if(aliPageKey(tab.url)!==aliPageKey(url))return false;
        return put(m.sessionId!,m.capture!,url,id);
      }).then(reply,()=>reply(false));
      return true;
    }
    if(!['fas/ali-start','fas/ali-stop','fas/ali-add','fas/ali-clear','fas/ali-listing-mode'].includes(m.type??''))return;
    if(!sender.url?.startsWith(browser.runtime.getURL('/'))){reply({error:'Forbidden'});return;}
    const run=async()=>{
      if(m.type==='fas/ali-start'){
        if(stopping)throw Error('Recording is stopping');
        await serialize(async()=>{
          const old=await getAliSession();if(old?.active)return;
          if((old?.products.length||old?.sellers.length)&&!m.replace)throw Error('Export or confirm replacement of previous recording');
          await write({id:crypto.randomUUID(),active:true,startedAt:new Date().toISOString(),stoppedAt:null,
            includeListing:!!m.includeListing,products:[],sellers:[]});
        });
        await capture(m.tabId,true);await refreshBadge(m.tabId).catch(()=>{});
      }else if(m.type==='fas/ali-add'){await capture(m.tabId,true);}
      else if(m.type==='fas/ali-listing-mode'){
        await serialize(async()=>{const s=await getAliSession();if(s?.active)await write({...s,includeListing:!!m.includeListing});});
        await capture(m.tabId,true);
      }else if(m.type==='fas/ali-clear'){
        await serialize(async()=>{const s=await getAliSession();if(s?.active)throw Error('Stop recording before clearing');await browser.storage.local.remove('aliSession');});
      }else{
        if(stopping)throw Error('Recording is stopping');
        stopping=true;
        try{
          await capture(m.tabId,true);
          await Promise.allSettled([...jobs.values()]);
          await serialize(async()=>{const s=await getAliSession();if(s?.active)await write({...s,active:false,stoppedAt:new Date().toISOString()});});
        }finally{stopping=false;await refreshBadge(m.tabId).catch(()=>{});}
      }
      return {session:await getAliSession()};
    };
    void run().then(reply,e=>reply({error:String((e as Error).message??e)}));
    return true;
  });
}
