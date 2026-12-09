// Background-only registry: helper tabs never enter user recording queues.
const tabs=new Set<number>();
export const isPriceHelperTab=(id:number)=>tabs.has(id);
export const markPriceHelper=(id:number)=>tabs.add(id);
export const forgetPriceHelper=(id:number)=>tabs.delete(id);
/** Single ordinary hidden navigation across marketplaces and enrichment.
 * Do not acquire this lane for user-tab reads or history mutations. */
let tail:Promise<unknown>=Promise.resolve();
export function runHelperTask<T>(work:()=>Promise<T>):Promise<T>{
  const task=tail.then(work);
  tail=task.catch(()=>{});
  return task;
}
export async function boundedRead<T>(work:Promise<T>,ms:number):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([work,new Promise<T>((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT')),Math.max(1,ms));})]);}
  finally{clearTimeout(timer);}
}
