// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
import {buildJsonCollectionBlob,buildJsonCollectionPages,formatJsonCollection} from './json-collection';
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
