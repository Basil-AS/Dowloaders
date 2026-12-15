import {createQualityCoverage,qualityCoverage,type QualityRow} from './commerce-quality';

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
class BlobWriter{
  private parts:Blob[]=[];
  private buffer='';
  append(value:string){
    if(this.buffer.length+value.length>CHUNK_CHARS)this.flush();
    if(value.length>CHUNK_CHARS)this.parts.push(new Blob([value]));
    else this.buffer+=value;
  }
  private flush(){if(this.buffer){this.parts.push(new Blob([this.buffer]));this.buffer='';}}
  finish(){this.flush();return new Blob(this.parts,{type:MIME});}
}
const yieldToUi=()=>new Promise<void>(resolve=>setTimeout(resolve,0));

/** Incremental projection and serialization. Only one audited product is
 * materialized at a time; the final Blob still contains the full export.
 * No global audited array, no full JSON string, no context-based truncation.
 * The caller supplies an immutable recording snapshot. */
export async function buildJsonCollectionBlob<T,R extends QualityRow>(spec:JsonCollectionSpec<T,R>):Promise<Blob>{
  validate(spec.header);
  const writer=new BlobWriter(),coverage=createQualityCoverage();
  writer.append('{\n');
  for(const [key,value] of Object.entries(spec.header)){
    const json=JSON.stringify(value,null,2);if(json===undefined)continue;
    writer.append('  '+JSON.stringify(key)+': '+indent(json,2)+',\n');
  }
  writer.append('  "products": [');
  let budgetStart=performance.now();
  for(let i=0;i<spec.rows.length;i++){
    const row=spec.project(spec.rows[i]!,i);coverage.add(row);
    writer.append((i?',\n':'\n')+'    '+indent(JSON.stringify(row,null,2),4));
    if((i+1)%64===0||performance.now()-budgetStart>=12){
      await yieldToUi();budgetStart=performance.now();
    }
  }
  writer.append((spec.rows.length?'\n  ':'')+'],\n  "qualityCoverage": '+indent(JSON.stringify(coverage.finish(),null,2),2)+'\n}\n');
  return writer.finish();
}
