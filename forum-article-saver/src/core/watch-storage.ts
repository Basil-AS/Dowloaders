import { browser } from 'wxt/browser';
import { WATCH_PREFIX, watchTarget, type Watch } from './price-watch';
export async function listWatches(): Promise<Watch[]> {
  const local=browser.storage.local;
  let keys:string[];
  try{keys=typeof local.getKeys==='function'?await local.getKeys():Object.keys(await local.get(null));}
  catch{keys=Object.keys(await local.get(null));}
  keys=keys.filter(k=>k.startsWith(WATCH_PREFIX));
  if(!keys.length)return [];
  const all=await local.get(keys);
  return Object.entries(all).flatMap(([key,value])=>{
    const w=value as Watch|undefined;
    return w&&typeof w.id==='string'&&key===WATCH_PREFIX+w.id&&typeof w.title==='string'&&typeof w.url==='string'&&Array.isArray(w.points)&&watchTarget(w.url)?.id===w.id?[w]:[];
  });
}
