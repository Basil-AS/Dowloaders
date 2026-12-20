import {encodeToon} from './toon-export';
import {createQualityCoverage,qualityCoverage,type QualityRow} from './commerce-quality';
import {createWorkBudget} from './cooperative-work';

export type StructuredExportFormat='json'|'toon';
export interface JsonCollectionSpec<T,R extends QualityRow>{
  header:Record<string,unknown>;
  rows:readonly T[];
  project:(row:T,index:number)=>R;
}
function validate(header:Record<string,unknown>){
  if(Object.hasOwn(header,'products')||Object.hasOwn(header,'qualityCoverage'))throw Error('JSON_COLLECTION_RESERVED_KEY');
}
/** Synchronous representation for explicit clipboard copies and legacy callers. */
export function formatJsonCollection<T,R extends QualityRow>(spec:JsonCollectionSpec<T,R>,format:StructuredExportFormat='json'):string{
  validate(spec.header);
  const products=spec.rows.map(spec.project);
  const document={...spec.header,products,qualityCoverage:qualityCoverage(products)};
  return format==='toon'?encodeToon(document):JSON.stringify(document,null,2);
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
export function buildJsonCollectionBlob<T,R extends QualityRow>(spec:JsonCollectionSpec<T,R>,budget=createWorkBudget(),format:StructuredExportFormat='json'):Promise<Blob>{
  return format==='toon'?buildToonCollectionPages({...spec,pages:[spec.rows],count:spec.rows.length},{},budget):buildJsonCollectionPages({...spec,pages:[spec.rows],count:spec.rows.length},budget);
}
export interface JsonHeaderArray{
  key:string;count:number;pages:Iterable<readonly unknown[]>|AsyncIterable<readonly unknown[]>;
}
export interface JsonCollectionPages<T,R extends QualityRow>{header:Record<string,unknown>;headerArrays?:readonly JsonHeaderArray[];pages:Iterable<readonly T[]>|AsyncIterable<readonly T[]>;count:number;project:(row:T,index:number)=>R}
export interface JsonExportCountMetadata {status?:string;scope?:string;revision?:string|number}
export interface JsonExportCountManifest {
  primary:{key:'products';expected:number;written:number};
  arrays:{key:string;expected:number;written:number}[];
  status?:string;
  scope?:string;
  revision?:string|number;
}
/** Create a count report for non-JSON serializers after their independently
 * iterated source collections have been verified. JSON uses the writer below
 * so its counts are tied directly to serialized array lengths. */
export function verifiedExportCountManifest(
  primary:{expected:number;written:number},
  arrays:{key:string;expected:number;written:number}[],
  metadata:JsonExportCountMetadata={},
):JsonExportCountManifest{
  if(!Number.isSafeInteger(primary.expected)||primary.expected<0||primary.written!==primary.expected||
    arrays.some(a=>!a.key||!Number.isSafeInteger(a.expected)||a.expected<0||a.written!==a.expected))
    throw Error('JSON_COLLECTION_COUNT');
  return {primary:{key:'products',...primary},arrays:arrays.map(a=>({...a})),
    ...(metadata.status!==undefined?{status:metadata.status}:{}),
    ...(metadata.scope!==undefined?{scope:metadata.scope}:{}),
    ...(metadata.revision!==undefined?{revision:metadata.revision}:{})};
}
/** The iterable may perform short, revision-fenced IndexedDB reads. No
 * file is returned if iteration, validation or projection fails. */
export async function buildJsonCollectionPages<T,R extends QualityRow>(spec:JsonCollectionPages<T,R>,budget=createWorkBudget()):Promise<Blob>{
  validate(spec.header);
  if(!Number.isSafeInteger(spec.count)||spec.count<0)throw Error('JSON_COLLECTION_COUNT');
  const keys=new Set(Object.keys(spec.header));
  for(const array of spec.headerArrays??[]){
    if(!array.key||keys.has(array.key)||array.key==='products'||array.key==='qualityCoverage')throw Error('JSON_COLLECTION_RESERVED_KEY');
    if(!Number.isSafeInteger(array.count)||array.count<0)throw Error('JSON_COLLECTION_COUNT');
    keys.add(array.key);
  }
  const writer=new BlobWriter(),coverage=createQualityCoverage();
  writer.append('{\n');
  for(const [key,value] of Object.entries(spec.header)){
    const json=JSON.stringify(value,null,2);if(json===undefined)continue;
    writer.append('  '+JSON.stringify(key)+': '+indent(json,2)+',\n');
    const pause=budget.checkpoint();if(pause)await pause;
  }
  // Provider-owned arrays (e.g. sellers) are serialized page by page.
  // Never place a partially iterated array in a completed output.
  for(const array of spec.headerArrays??[]){
    writer.append('  '+JSON.stringify(array.key)+': [');
    let seen=0;
    for await(const page of array.pages)for(const item of page){
      if(seen>=array.count)throw Error('JSON_COLLECTION_COUNT');
      writer.append((seen?',\n':'\n')+'    '+indent(JSON.stringify(item,null,2)??'null',4));
      seen++;
      const pause=budget.checkpoint();if(pause)await pause;
    }
    if(seen!==array.count)throw Error('JSON_COLLECTION_COUNT');
    writer.append((seen?'\n  ':'')+'],\n');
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

/** Additive count-reporting API. Counts are returned only after the writer has
 * completed its exact expected-vs-emitted checks; failures return neither. */
export async function buildJsonCollectionPagesWithManifest<T,R extends QualityRow>(
  spec:JsonCollectionPages<T,R>,metadata:JsonExportCountMetadata={},budget=createWorkBudget(),format:StructuredExportFormat='json',
):Promise<{blob:Blob;manifest:JsonExportCountManifest}>{
  // Capture the declared contract before awaiting any page source. Callers may
  // update UI/session objects while an asynchronous export is in progress.
  const count=spec.count;
  const arrays=(spec.headerArrays??[]).map(array=>({...array}));
  const capturedMetadata={...metadata};
  const capturedSpec={...spec,count,headerArrays:arrays};
  const blob=await (format==='toon'?buildToonCollectionPages(capturedSpec,capturedMetadata,budget):buildJsonCollectionPages(capturedSpec,budget));
  return {blob,manifest:{
    primary:{key:'products',expected:count,written:count},
    arrays:arrays.map(array=>({key:array.key,expected:array.count,written:array.count})),
    ...(capturedMetadata.status!==undefined?{status:capturedMetadata.status}:{}),
    ...(capturedMetadata.scope!==undefined?{scope:capturedMetadata.scope}:{}),
    ...(capturedMetadata.revision!==undefined?{revision:capturedMetadata.revision}:{}),
  }};
}

/** Paged TOON v1: keep the original header, array identity and every row.
 * Fixed bounded batches allow the reference encoder to use tabular arrays
 * when a batch is uniform, without loading all the recording into memory.
 * A TOON consumer concatenates batch.rows by batch.key in file order. */
const TOON_BATCH_SIZE=128;
export async function buildToonCollectionPages<T,R extends QualityRow>(spec:JsonCollectionPages<T,R>,metadata:JsonExportCountMetadata={},budget=createWorkBudget()):Promise<Blob>{
  validate(spec.header);
  const keys=new Set(Object.keys(spec.header));
  const arrays=spec.headerArrays??[];
  if(!Number.isSafeInteger(spec.count)||spec.count<0)throw Error('JSON_COLLECTION_COUNT');
  for(const array of arrays){
    if(!array.key||keys.has(array.key)||array.key==='products'||array.key==='qualityCoverage')throw Error('JSON_COLLECTION_RESERVED_KEY');
    if(!Number.isSafeInteger(array.count)||array.count<0)throw Error('JSON_COLLECTION_COUNT');
    keys.add(array.key);
  }
  const batchCount=[spec.count,...arrays.map(a=>a.count)].reduce((n,count)=>n+Math.ceil(count/TOON_BATCH_SIZE),0);
  const writer=new BlobWriter('text/toon;charset=utf-8'),coverage=createQualityCoverage();
  writer.append(encodeToon({exportSchema:'dowloaders-toon-paged-v1',header:spec.header})+'\n');
  writer.append('batches['+batchCount+']:');
  let emitted=0;
  async function writeRows<V>(key:string,count:number,pages:Iterable<readonly V[]>|AsyncIterable<readonly V[]>,project:(v:V,index:number)=>unknown){
    let rows:unknown[]=[],seen=0;
    function flush(){
      if(!rows.length)return;
      // A list-item object starts at depth 1; its subsequent fields and
      // nested row data retain the official encoder's relative indentation.
      const lines=encodeToon({key,rows}).split('\n');
      writer.append('\n  - '+lines[0]);
      for(const line of lines.slice(1))writer.append('\n    '+line);
      emitted++;rows=[];
    }
    for await(const page of pages)for(const item of page){
      if(seen>=count)throw Error('JSON_COLLECTION_COUNT');
      rows.push(project(item,seen++));
      if(rows.length===TOON_BATCH_SIZE)flush();
      const pause=budget.checkpoint();if(pause)await pause;
    }
    if(seen!==count)throw Error('JSON_COLLECTION_COUNT');
    flush();
  }
  for(const a of arrays)await writeRows(a.key,a.count,a.pages,v=>v??null);
  await writeRows('products',spec.count,spec.pages,(v,i)=>{const row=spec.project(v,i);coverage.add(row);return row;});
  if(emitted!==batchCount)throw Error('JSON_COLLECTION_COUNT');
  const countManifest=verifiedExportCountManifest({expected:spec.count,written:spec.count},arrays.map(a=>({key:a.key,expected:a.count,written:a.count})),metadata);
  writer.append('\n'+encodeToon({qualityCoverage:coverage.finish(),countManifest}));
  return writer.finish();
}
