/** Coalesce concurrent wakes without losing a wake during a drain pass. */
export function createDrainScheduler(drain:()=>Promise<void>){
  let pending=false,running:Promise<void>|null=null;
  return function wake():Promise<void>{
    pending=true;
    if(!running){
      running=Promise.resolve().then(async()=>{
        try{while(pending){pending=false;await drain();}}
        finally{running=null;}
      });
    }
    return running;
  };
}
