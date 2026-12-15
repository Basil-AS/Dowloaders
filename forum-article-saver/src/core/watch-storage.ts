import {browser} from 'wxt/browser';
import {WATCH_PREFIX,WATCH_INTERVAL_KEY,type Watch,type WatchMinutes,type PricePoint} from './price-watch';
import {PriceHistoryStore,type WatchMetadata} from './price-history-store';

export const WATCH_CHANGE_KEY='priceWatchV4Changed';
async function legacy(){
  const local=browser.storage.local;
  let keys:string[];
  try{keys=typeof local.getKeys==='function'?await local.getKeys():Object.keys(await local.get(null));}
  catch{keys=Object.keys(await local.get(null));}
  const all=await local.get([...keys.filter(k=>k.startsWith(WATCH_PREFIX)),WATCH_INTERVAL_KEY]);
  const items:Watch[]=[];
  for(const [key,value] of Object.entries(all)){
    if(!key.startsWith(WATCH_PREFIX)||value===undefined)continue;
    const w=value as Watch;
    if(!w||key!==WATCH_PREFIX+w.id||typeof w.title!=='string'||typeof w.url!=='string'||!Array.isArray(w.points))
      throw Error('PRICE_STORAGE_INVALID_LEGACY');
    items.push(w);
  }
  return {items,minutes:all[WATCH_INTERVAL_KEY]};
}
export function createWatchRepository(name?:string){
  const store=new PriceHistoryStore(legacy,name);
  // A notification is not a second authoritative copy.
  const notify=(id:string|null)=>browser.storage.local.set({[WATCH_CHANGE_KEY]:{id,token:crypto.randomUUID()}}).catch(()=>{});
  return {
    read:(id:string)=>store.get(id),
    metadata:(id:string)=>store.getMetadata(id),
    list:()=>store.list(),
    listMetadata:()=>store.listMetadata(),
    due:(at:number,limit:number,eligible:(w:WatchMetadata)=>boolean)=>store.dueMetadata(at,limit,eligible),
    minutes:()=>store.minutes(),
    async add(w:Watch){await store.add(w);await notify(w.id);},
    async update(items:readonly WatchMetadata[],minutes?:WatchMinutes){
      if(!items.length&&minutes===undefined)return;
      await store.updateMetadata(items,minutes);await notify(items.length===1&&minutes===undefined?items[0]!.id:null);
    },
    async append(meta:WatchMetadata,point:PricePoint){const result=await store.append(meta,point);await notify(meta.id);return result;},
    async remove(id:string){
      await store.remove(id);await notify(id);
      // Explicit deletion must also remove the retained pre-migration backup.
      await browser.storage.local.remove(WATCH_PREFIX+id);
    },
    close:()=>store.close(),
  };
}
export const watchRepository=createWatchRepository();
export type WatchRepository=ReturnType<typeof createWatchRepository>;
export const listWatches=()=>watchRepository.list();
