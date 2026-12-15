/** Coalesce concurrent wakes without losing a wake during a drain pass. */
export function createDrainScheduler(drain:()=>Promise<void>){
  let pending=false,running:Promise<void>|null=null;
  return function wake():Promise<void>{
    pending=true;
    if(!running){
      running=Promise.resolve().then(async()=>{
        let failed=false,failure:unknown;
        try{
          while(pending){
            pending=false;
            try{await drain();}
            catch(error){if(!failed){failed=true;failure=error;}}
          }
          // Honor an explicit wake received during a failed pass; do not
          // automatically retry when no additional work was requested.
          if(failed)throw failure;
        }finally{running=null;}
      });
    }
    return running;
  };
}
