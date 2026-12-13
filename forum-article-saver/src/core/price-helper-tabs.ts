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
