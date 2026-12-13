/** Bounded dynamic executor; changes to the limit affect subsequent claims. */
export async function drainBoundedQueue<T>(options:{
  limit:()=>number|Promise<number>;next:()=>Promise<T|undefined>;
  work:(item:T)=>Promise<void>;allowed:()=>boolean;
}):Promise<void>{
  const active=new Set<Promise<void>>();
  let failed=false,failure:unknown;
  try{
    while(options.allowed()&&!failed){
      const requested=Number(await options.limit());
      const limit=Number.isFinite(requested)?Math.max(1,Math.min(4,Math.floor(requested))):1;
      if(!options.allowed()||failed)break;
      if(active.size>=limit){await Promise.race(active);continue;}
      const item=await options.next();
      if(item===undefined){if(!active.size)break;await Promise.race(active);continue;}
      const task=Promise.resolve().then(()=>options.work(item)).catch(e=>{if(!failed){failed=true;failure=e;}})
        .finally(()=>active.delete(task));
      active.add(task);
    }
  }finally{await Promise.allSettled(active);}
  if(failed)throw failure;
}
/** Serialize request starts, not their execution. */
export class PacedStartGate{
  private tail:Promise<unknown>=Promise.resolve();
  private lastStart=Number.NEGATIVE_INFINITY;
  async start<T>(gapMs:number,allowed:()=>Promise<boolean>,work:()=>Promise<T>):Promise<T|undefined>{
    const permit=this.tail.then(async()=>{
      const gap=Number.isFinite(gapMs)?Math.max(0,gapMs):0;
      const wait=Math.max(0,this.lastStart+gap-Date.now());
      if(wait)await new Promise<void>(resolve=>setTimeout(resolve,wait));
      if(!await allowed())return null;
      this.lastStart=Date.now();
      const task=Promise.resolve(work());void task.catch(()=>{});
      return {task};
    });
    this.tail=permit.catch(()=>{});
    const result=await permit;
    return result?.task;
  }
}
/** Exclusive monitoring waits for shared listing reads on the same provider. */
class MarketLane{
  private readers=0;
  private writing=false;
  private waiters:{exclusive:boolean;grant:()=>void}[]=[];
  async run<T>(exclusive:boolean,work:()=>Promise<T>):Promise<T>{
    await new Promise<void>(resolve=>{this.waiters.push({exclusive,grant:resolve});this.pump();});
    try{return await work();}
    finally{if(exclusive)this.writing=false;else this.readers--;this.pump();}
  }
  private pump(){
    if(this.writing)return;
    while(this.waiters.length){
      const next=this.waiters[0]!;
      if(next.exclusive){
        if(this.readers)return;
        this.waiters.shift();this.writing=true;next.grant();return;
      }
      this.waiters.shift();this.readers++;next.grant();
    }
  }
}
const lanes=new Map<string,MarketLane>();
export function withMarketRequest<T>(market:string,exclusive:boolean,work:()=>Promise<T>):Promise<T>{
  let lane=lanes.get(market);if(!lane){lane=new MarketLane();lanes.set(market,lane);}
  return lane.run(exclusive,work);
}

/** Fair global budget for rendered helper tabs. */
export class AsyncSlots{
  private active=0;
  private waiting:(()=>void)[]=[];
  constructor(private readonly capacity:number){}
  async run<T>(work:()=>Promise<T>):Promise<T>{
    if(this.active>=this.capacity)await new Promise<void>(resolve=>this.waiting.push(resolve));
    else this.active++;
    try{return await work();}
    finally{const next=this.waiting.shift();if(next)next();else this.active--;}
  }
}
