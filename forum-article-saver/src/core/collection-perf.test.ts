// @vitest-environment node
import 'fake-indexeddb/auto';
import {it,expect} from 'vitest';
import {RecordingStore} from './recording-store';
import {buildJsonCollectionBlob,formatJsonCollection} from './json-collection';
import {createWorkBudget} from './cooperative-work';
import {withCommerceQuality,RETAIL_FIELDS} from './commerce-quality';
const product=(i:number)=>({id:String(i),name:'Synthetic item '+i,url:'https://example.test/product/'+i,currency:'RUB',price:100+i,description:'Synthetic description',specifications:{Volume:'100 ml'},source:'product'});
const rounded=(n:number)=>Math.round(n*100)/100;
function percent(values:number[],p:number){const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.max(0,Math.ceil(sorted.length*p)-1)]??0;}
function usage<T>(run:()=>T){
  const at=performance.now(),cpu=process.cpuUsage(),heap=process.memoryUsage().heapUsed;
  const value=run(),used=process.cpuUsage(cpu);
  return {value,wallMs:rounded(performance.now()-at),cpuMs:rounded((used.user+used.system)/1000),heapDeltaBytes:process.memoryUsage().heapUsed-heap};
}
async function asyncUsage<T>(run:()=>Promise<T>){
  const at=performance.now(),cpu=process.cpuUsage(),heap=process.memoryUsage().heapUsed;
  const value=await run(),used=process.cpuUsage(cpu);
  return {value,wallMs:rounded(performance.now()-at),cpuMs:rounded((used.user+used.system)/1000),heapDeltaBytes:process.memoryUsage().heapUsed-heap};
}
const benchmark=process.env.FAS_BENCH?it:it.skip;
benchmark.each([100,1000,10000])('reports reproducible synthetic collection metrics for %i rows',async(n)=>{
  const source={id:'example',active:true,paused:false,products:Array.from({length:n},(_,i)=>product(i)),tasks:[]};
  const store=new RecordingStore(async()=>source,crypto.randomUUID());
  try{
    const migrated=await asyncUsage(()=>store.read<typeof source>('wbSession'));
    let current=migrated.value!;
    const times:number[]=[];
    for(let i=0;i<20;i++){
      current={...current,paused:!current.paused};
      const at=performance.now(),result=await store.commit('wbSession',current);
      times.push(performance.now()-at);
      expect(result).toMatchObject({writes:0,visitedRows:0,changedCollections:0});
    }
    const spec={header:{schemaVersion:1},rows:current.products,project:(p:ReturnType<typeof product>)=>withCommerceQuality(p,RETAIL_FIELDS)};
    const legacy=usage(()=>formatJsonCollection(spec));
    const budget=createWorkBudget();
    const incremental=await asyncUsage(()=>buildJsonCollectionBlob(spec,budget));
    expect(JSON.parse(await incremental.value.text())).toEqual(JSON.parse(legacy.value));
    const {value:_old,...oldMetrics}=legacy,{value:_new,...newMetrics}=incremental;
    console.log('FAS_COLLECTION_BENCH',JSON.stringify({n,migrateMs:migrated.wallMs,metadataMedianMs:rounded(percent(times,.5)),metadataP95Ms:rounded(percent(times,.95)),
      metadataVisitedRows:0,metadataWrites:0,legacyJsonBytes:new TextEncoder().encode(legacy.value).length,blobBytes:incremental.value.size,
      sync:oldMetrics,incremental:{...newMetrics,yields:budget.yields}}));
  }finally{await store.close();}
},30000);
