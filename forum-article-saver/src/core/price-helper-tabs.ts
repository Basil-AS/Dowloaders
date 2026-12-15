import {AsyncSlots} from './marketplace-queue';
// Background-only registry: helper tabs never enter user recording queues.
const tabs=new Set<number>();
export const isPriceHelperTab=(id:number)=>tabs.has(id);
export const markPriceHelper=(id:number)=>tabs.add(id);
export const forgetPriceHelper=(id:number)=>tabs.delete(id);
/** At most two hidden helper tabs globally and one per provider. */
const slots=new AsyncSlots(2);
const tails=new Map<string,Promise<unknown>>();
export function runHelperTask<T>(work:()=>Promise<T>,market='legacy'):Promise<T>{
  const task=(tails.get(market)??Promise.resolve()).then(()=>slots.run(work));
  const tail=task.catch(()=>{});tails.set(market,tail);
  void tail.then(()=>{if(tails.get(market)===tail)tails.delete(market);});
  return task;
}
export async function boundedRead<T>(work:Promise<T>,ms:number):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([work,new Promise<T>((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT')),Math.max(1,ms));})]);}
  finally{clearTimeout(timer);}
}

// Both rendered readers must finish the initial blank navigation before
// issuing a product navigation. Chromium may otherwise cancel that navigation.
type BlankHelperTab={active?:boolean;discarded?:boolean;url?:string;pendingUrl?:string;status?:string};
export async function waitForBlankHelper(
  getTab:()=>Promise<BlankHelperTab>,allowed:()=>Promise<boolean>,timeoutMs=5000,
):Promise<'CANCELLED'|'TAB_UNAVAILABLE'|'TIMEOUT'|null>{
  const deadline=Date.now()+timeoutMs;
  while(Date.now()<deadline){
    if(!await allowed())return 'CANCELLED';
    const tab=await boundedRead(getTab(),deadline-Date.now());
    if(tab.active||tab.discarded||tab.url&&tab.url!=='about:blank'||tab.pendingUrl&&tab.pendingUrl!=='about:blank')return 'TAB_UNAVAILABLE';
    if(tab.status==='complete')return await allowed()?null:'CANCELLED';
    await new Promise<void>(resolve=>setTimeout(resolve,Math.min(100,Math.max(1,deadline-Date.now()))));
  }
  return 'TIMEOUT';
}
