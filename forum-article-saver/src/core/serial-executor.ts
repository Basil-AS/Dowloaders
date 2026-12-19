/** A single mutation lane. Failed work does not poison subsequent commands. */
export function createSerialExecutor(){
  let tail:Promise<unknown>=Promise.resolve();
  return <T>(run:()=>Promise<T>):Promise<T>=>{
    const job=tail.then(run);tail=job.catch(()=>{});return job;
  };
}
