import {createQualityCoverage,qualityCoverage,type QualityRow} from './commerce-quality';
import {createWorkBudget} from './cooperative-work';

export interface JsonCollectionSpec<T,R extends QualityRow>{
  header:Record<string,unknown>;
  rows:readonly T[];
  project:(row:T,index:number)=>R;
}
function validate(header:Record<string,unknown>){
  if(Object.hasOwn(header,'products')||Object.hasOwn(header,'qualityCoverage'))throw Error('JSON_COLLECTION_RESERVED_KEY');
}
/** Synchronous representation for explicit clipboard copies and legacy callers. */
export function formatJsonCollection<T,R extends QualityRow>(spec:JsonCollectionSpec<T,R>):string{
  validate(spec.header);
  const products=spec.rows.map(spec.project);
  return JSON.stringify({...spec.header,products,qualityCoverage:qualityCoverage(products)},null,2);
}
const MIME='application/json;charset=utf-8';
const CHUNK_CHARS=64*1024;
const indent=(json:string,n:number)=>json.replace(/\n/g,'\n'+' '.repeat(n));
export class BlobWriter{
  constructor(private readonly mime:string=MIME){}
  private parts:Blob[]=[];
  private buffer='';
  append(value:string){
    if(this.buffer.length+value.length>CHUNK_CHARS)this.flush();
    if(value.length>CHUNK_CHARS)this.parts.push(new Blob([value]));
    else this.buffer+=value;
  }
  private flush(){if(this.buffer){this.parts.push(new Blob([this.buffer]));this.buffer='';}}
  finish(){this.flush();return new Blob(this.parts,{type:this.mime});}
}

/** Incremental projection and serialization. Only one audited product is
 * materialized at a time; the final Blob still contains the full export.
 * No global audited array, no full JSON string, no context-based truncation.
 * The caller supplies an immutable recording snapshot. */
export function buildJsonCollectionBlob<T,R extends QualityRow>(spec:JsonCollectionSpec<T,R>,budget=createWorkBudget()):Promise<Blob>{
  return buildJsonCollectionPages({...spec,pages:[spec.rows],count:spec.rows.length},budget);
}
export interface JsonCollectionPages<T,R extends QualityRow>{header:Record<string,unknown>;pages:Iterable<readonly T[]>|AsyncIterable<readonly T[]>;count:number;project:(row:T,index:number)=>R}
/** The iterable may perform short, revision-fenced IndexedDB reads. No
 * file is returned if iteration, validation or projection fails. */
export async function buildJsonCollectionPages<T,R extends QualityRow>(spec:JsonCollectionPages<T,R>,budget=createWorkBudget()):Promise<Blob>{
  validate(spec.header);
  if(!Number.isSafeInteger(spec.count)||spec.count<0)throw Error('JSON_COLLECTION_COUNT');
  const writer=new BlobWriter(),coverage=createQualityCoverage();
  writer.append('{\n');
  for(const [key,value] of Object.entries(spec.header)){
    const json=JSON.stringify(value,null,2);if(json===undefined)continue;
    writer.append('  '+JSON.stringify(key)+': '+indent(json,2)+',\n');
    const pause=budget.checkpoint();if(pause)await pause;
  }
  writer.append('  "products": [');
  let count=0;
  for await(const page of spec.pages)for(const item of page){
    if(count>=spec.count)throw Error('JSON_COLLECTION_COUNT');
    const row=spec.project(item,count);coverage.add(row);
    writer.append((count?',\n':'\n')+'    '+indent(JSON.stringify(row,null,2),4));
    count++;
    if(count<spec.count){const pause=budget.checkpoint();if(pause)await pause;}
  }
  if(count!==spec.count)throw Error('JSON_COLLECTION_COUNT');
  writer.append((count?'\n  ':'')+'],\n  "qualityCoverage": '+indent(JSON.stringify(coverage.finish(),null,2),2)+'\n}\n');
  return writer.finish();
}
