import {describe,expect,it} from 'vitest';
import {decode} from '@toon-format/toon';
import {encodeToon} from './toon-export';
import {buildJsonCollectionPagesWithManifest,formatJsonCollection} from './json-collection';
import {withCommerceQuality} from './commerce-quality';

const row=(i:number)=>withCommerceQuality({sku:'000'+i,name:'Товар '+i,price:i,available:false,variants:[{id:'0001',price:null}]},{});
describe('TOON export',()=>{
  it('round-trips JSON types and escaped Unicode without coercing identifiers',()=>{
    const source={sku:'00001234567890123456789',title:'Товар, "тест"\nСледующая строка',zero:0,flag:false,missing:null,label:'null',nested:[{id:'0001',price:2.5}],omitted:undefined};
    expect(decode(encodeToon(source))).toEqual(JSON.parse(JSON.stringify(source)));
  });
  it('preserves direct legacy structured export fields',()=>{
    const spec={header:{site:'example'},rows:[0,1,2],project:row};
    expect(decode(formatJsonCollection(spec,'toon'))).toEqual(JSON.parse(formatJsonCollection(spec)));
  });
  it.each([0,1,257,1000])('preserves %i products, ordered sellers, and verified counts across batches',async(count)=>{
    const rows=Array.from({length:count},(_,i)=>i);
    const sellers=[{id:'0001',name:'A'},{id:'0002',name:'B'}];
    const spec={header:{site:'example',url:'https://example.com/'},headerArrays:[{key:'sellers',count:sellers.length,pages:[sellers.slice(0,1),sellers.slice(1)]}],count,pages:[rows.slice(0,23),rows.slice(23)],project:row};
    const json=await buildJsonCollectionPagesWithManifest(spec,{status:'stopped'});
    const toon=await buildJsonCollectionPagesWithManifest(spec,{status:'stopped'},undefined,'toon');
    const original=JSON.parse(await json.blob.text());
    const parsed=decode(await toon.blob.text()) as unknown as {exportSchema:string;header:object;batches:{key:string;rows:unknown[]}[];qualityCoverage:unknown;countManifest:unknown};
    expect(parsed.exportSchema).toBe('dowloaders-toon-paged-v1');
    expect(parsed.header).toEqual(spec.header);
    expect(parsed.batches.filter(b=>b.key==='products').flatMap(b=>b.rows)).toEqual(original.products);
    expect(parsed.batches.filter(b=>b.key==='sellers').flatMap(b=>b.rows)).toEqual(original.sellers);
    expect(parsed.qualityCoverage).toEqual(original.qualityCoverage);
    expect(parsed.countManifest).toEqual(json.manifest);
    expect(toon.manifest).toEqual(json.manifest);
    expect(toon.blob.type).toBe('text/toon;charset=utf-8');
  });
  it('rejects missing records rather than silently truncating',async()=>{
    await expect(buildJsonCollectionPagesWithManifest({header:{},count:2,pages:[[0]],project:row},{},undefined,'toon')).rejects.toThrow('JSON_COLLECTION_COUNT');
  });
  it('reduces bytes for uniform flat rows compared with compact JSON',()=>{
    const data={products:Array.from({length:200},(_,i)=>({sku:'sku-'+i,name:'Product '+i,price:i,currency:'RUB'}))};
    const bytes=(value:string)=>new TextEncoder().encode(value).length;
    expect(bytes(encodeToon(data))).toBeLessThan(bytes(JSON.stringify(data)));
  });
});
