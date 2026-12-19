// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
import {buildJsonCollectionBlob,buildJsonCollectionPages,buildJsonCollectionPagesWithManifest,formatJsonCollection} from './json-collection';
import {withCommerceQuality,RETAIL_FIELDS} from './commerce-quality';
const product=(i:number,description:string|null=null)=>({sku:String(9007199254740991n+BigInt(i)),name:'Пример 🛒 "+\n\\ '+i,url:'https://example.test/product/'+i,currency:'RUB',price:i,available:false,description,specifications:{},source:'product'});
const project=(row:ReturnType<typeof product>)=>withCommerceQuality(row,RETAIL_FIELDS);
describe('incremental JSON collection export',()=>{
  it('matches the complete legacy JSON, including null, false, zero, Unicode and exact string IDs',async()=>{
    const spec={header:{schemaVersion:1,site:'Fixture',collection:{active:false},sellers:[],omitted:undefined},rows:[product(0),product(1)],project};
    const blob=await buildJsonCollectionBlob(spec);
    expect(blob.type).toBe('application/json;charset=utf-8');
    const result=JSON.parse(await blob.text());
    expect(result).toEqual(JSON.parse(formatJsonCollection(spec)));
    expect(result.products[0]).toMatchObject({price:0,available:false,description:null,sku:'9007199254740991'});
    expect(result.products[1].sku).toBe('9007199254740992');
  });
  it.each([0,100,1000,10000])('preserves order and counts and projects each of %i records only once',async(n)=>{
    const rows=Array.from({length:n},(_,i)=>product(i));
    const once=vi.fn(project);
    const blob=await buildJsonCollectionBlob({header:{schemaVersion:1},rows,project:once});
    const result=JSON.parse(await blob.text());
    expect(once).toHaveBeenCalledTimes(n);
    expect(result.products.map((p:{sku:string})=>p.sku)).toEqual(rows.map(p=>p.sku));
    expect(result.qualityCoverage.total).toBe(n);
    if(n)expect(result.qualityCoverage.fields.price.present).toBe(n);
  },30000);
  it('keeps large records intact and rejects reserved envelope keys',async()=>{
    const row={...product(0),description:'Абв🧪'.repeat(30000)};
    const spec={header:{},rows:[row],project};
    expect(JSON.parse(await (await buildJsonCollectionBlob(spec)).text()).products[0].description).toBe(row.description);
    await expect(buildJsonCollectionBlob({...spec,header:{products:[]}})).rejects.toThrow('RESERVED_KEY');
  });
});

it('writes paged auxiliary arrays without changing product coverage and rejects incomplete or duplicate arrays',async()=>{
  const sellers=[{id:'one',name:'Пример'},null,{id:'two',name:'Другой'}];
  const base={header:{site:'Fixture'},count:1,pages:[[product(0)]],project};
  const spec={...base,headerArrays:[{key:'sellers',count:sellers.length,pages:[sellers.slice(0,1),sellers.slice(1)]}]};
  const value=JSON.parse(await (await buildJsonCollectionPages(spec)).text());
  expect(value).toEqual(JSON.parse(formatJsonCollection({header:{site:'Fixture',sellers},rows:[product(0)],project})));
  await expect(buildJsonCollectionPages({...base,headerArrays:[{key:'sellers',count:4,pages:[sellers]}]})).rejects.toThrow('COUNT');
  await expect(buildJsonCollectionPages({...base,headerArrays:[{key:'sellers',count:2,pages:[sellers]}]})).rejects.toThrow('COUNT');
  await expect(buildJsonCollectionPages({...base,headerArrays:[{key:'products',count:0,pages:[]}]})).rejects.toThrow('RESERVED_KEY');
  await expect(buildJsonCollectionPages({...base,headerArrays:[{key:'site',count:0,pages:[]}]})).rejects.toThrow('RESERVED_KEY');
  await expect(buildJsonCollectionPages({...base,headerArrays:[{key:'sellers',count:0,pages:[]},{key:'sellers',count:0,pages:[]}]})).rejects.toThrow('RESERVED_KEY');
});

describe('JSON export count manifest',()=>{
  const base={header:{site:'Fixture'},count:1,pages:[[product(0)]],project};
  it('returns exact emitted product and auxiliary counts plus provided provenance metadata',async()=>{
    const sellers=[{id:'one'}];
    const result=await buildJsonCollectionPagesWithManifest({...base,headerArrays:[{key:'sellers',count:1,pages:[sellers]}]},
      {status:'paused',scope:'selected listing',revision:7});
    expect(result.manifest).toEqual({primary:{key:'products',expected:1,written:1},arrays:[{key:'sellers',expected:1,written:1}],status:'paused',scope:'selected listing',revision:7});
    expect(JSON.parse(await result.blob.text()).products).toHaveLength(result.manifest.primary.written);
  });
  it('reports an empty export as zero only after exact validation',async()=>{
    const result=await buildJsonCollectionPagesWithManifest({...base,count:0,pages:[]});
    expect(result.manifest).toEqual({primary:{key:'products',expected:0,written:0},arrays:[]});
    expect(JSON.parse(await result.blob.text()).products).toEqual([]);
  });
  it('uses the entry-time count and metadata snapshot while async pages are pending',async()=>{
    let release!:()=>void,started!:()=>void;
    const waiting=new Promise<void>(resolve=>{release=resolve;});
    const began=new Promise<void>(resolve=>{started=resolve;});
    const arraySpec={key:'sellers',count:1,pages:(async function*(){started();await waiting;yield [{id:'seller'}];})()};
    const spec={...base,headerArrays:[arraySpec]};
    const metadata={status:'paused',scope:'selected',revision:4};
    const pending=buildJsonCollectionPagesWithManifest(spec,metadata);
    await began;
    spec.count=99;arraySpec.count=88;arraySpec.key='changed';metadata.status='running';metadata.revision=5;
    release();
    const result=await pending;
    expect(result.manifest).toEqual({primary:{key:'products',expected:1,written:1},arrays:[{key:'sellers',expected:1,written:1}],status:'paused',scope:'selected',revision:4});
  });
  it.each([
    {count:2,pages:[[product(0)]],label:'under'},
    {count:1,pages:[[product(0),product(1)]],label:'over'},
  ])('does not return a blob or manifest for $label-emitted data',async({count,pages})=>{
    await expect(buildJsonCollectionPagesWithManifest({...base,count,pages})).rejects.toThrow('JSON_COLLECTION_COUNT');
  });
});
