/** Yield a task only when a time slice is consumed. A fixed record count
 * unnecessarily delays fast exports and does not bound expensive records. */
const yieldToUi=()=>{
  const scheduler=(globalThis as typeof globalThis&{scheduler?:{yield?:()=>Promise<void>}}).scheduler;
  return typeof scheduler?.yield==='function'?scheduler.yield():new Promise<void>(resolve=>setTimeout(resolve,0));
};
export function createWorkBudget(options:{sliceMs?:number;now?:()=>number;yieldTask?:()=>Promise<void>}={}){
  const now=options.now??(()=>performance.now()),yieldTask=options.yieldTask??yieldToUi;
  const slice=options.sliceMs??12;
  if(!Number.isFinite(slice)||slice<=0)throw Error('INVALID_WORK_BUDGET');
  let started=now(),yields=0;
  return {
    checkpoint():Promise<void>|undefined{
      if(now()-started<slice)return undefined;
      yields++;
      return yieldTask().then(()=>{started=now();});
    },
    get yields(){return yields;},
  };
}
