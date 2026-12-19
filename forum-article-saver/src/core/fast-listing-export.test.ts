// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect} from 'vitest';
import {RecordingStore} from './recording-store';
import {fastKey,formatFastSession,type FastSession,type FastRow,type FastSessionHeader} from './fast-listing';
import {exportFastCollection} from './fast-listing-export';
import {collectionFilename} from './collection-filename';

const at='2026-01-02T03:04:05.000Z',scope='https://www.ozon.ru/search/';
function row(i:number):FastRow{
  const sku=String(100001+i);
  return {key:sku,product:{sku,url:'https://www.ozon.ru/product/example-'+sku+'/',title:i<4?'Example 🛒':'Different '+i,source:'listing',price:null,listingPrice:i,listingPriceLabel:i+' ₽',listingPriceBasis:'displayed',currency:'RUB',originalPrice:null,cardPrice:null,rating:null,reviewCount:null,reviewCountLabel:null,images:[],observedAt:at},
    captureSource:{kind:'listing',sourceUrl:scope,passId:'fixture',position:i,observedAt:at}};
}
function fixture(n:number):FastSession{
  return {id:'fixture',market:'ozon',active:false,paused:false,generation:1,startedAt:at,stoppedAt:at,sourceTabId:1,scopeHash:'fixture',sourceUrl:scope,rows:Array.from({length:n},(_,i)=>row(i)),lastError:null};
}
describe('paged listing file exports',()=>{
  it.each([1,5,257])('preserves both full formats, order, quality coverage and filename for %i items',async(n)=>{
    const session=fixture(n),store=new RecordingStore(async()=>session,crypto.randomUUID());
    try{
      const view=(await store.openCollection<FastSessionHeader,FastRow>(fastKey('ozon'),'rows',session.id,4))!;
      for(const format of ['md','txt','json'] as const){
        const {data,name,manifest}=await exportFastCollection(view,format,true,'Ozon');
        const actual=await data.text(),expected=formatFastSession(session,format,true,'Ozon');
        if(format==='md'||format==='txt')expect(actual).toBe(expected);
        else expect({...JSON.parse(actual),exportedAt:null}).toEqual({...JSON.parse(expected),exportedAt:null});
        expect(name).toBe(collectionFilename({site:'Ozon',items:session.rows.map(r=>({id:r.key,title:('title' in r.product?r.product.title:r.product.name)??r.key})),startedAt:at},format,true));
        if(format==='txt'){expect(name.endsWith('.txt')).toBe(true);expect(data.type).toBe('text/plain;charset=utf-8');expect(actual).not.toMatch(/^#{1,6}\s|^\s*[-*]\s|^\s*~{3}/m);}
        if(format==='json')expect(manifest).toMatchObject({primary:{key:'products',expected:n,written:n},arrays:[],status:'stopped',scope:'ozon:listing:fixture',revision:view.revision});
        else expect(manifest).toBeUndefined();
      }
    }finally{await store.close();}
  });
  it('can export a stopped capture twice using a new bounded view after reopening',async()=>{
    const active={...fixture(5),active:true,stoppedAt:null},name=crypto.randomUUID();
    const store=new RecordingStore(async()=>active,name);
    try{
      const before=(await store.summary(fastKey('ozon')))!;
      await store.patchFast(fastKey('ozon'),{id:before.id,generation:before.generation!,revision:before.revision},{active:false,paused:false,generation:before.generation!+1,stoppedAt:at});
      const json=await exportFastCollection((await store.openCollection<FastSessionHeader,FastRow>(fastKey('ozon'),'rows',active.id))!,'json',true,'Ozon');
      await store.close();
      const reopened=new RecordingStore(async()=>active,name);
      try{
        const view=(await reopened.openCollection<FastSessionHeader,FastRow>(fastKey('ozon'),'rows',active.id))!;
        expect(view.meta.active).toBe(false);expect(view.count).toBe(5);
        const md=await exportFastCollection(view,'md',true,'Ozon');
        const items=[...(await md.data.text()).matchAll(/~~~json\n([\s\S]*?)\n~~~/g)].map(m=>JSON.parse(m[1]!));
        expect(items).toEqual(JSON.parse(await json.data.text()).products);
      }finally{await reopened.close();}
    }finally{await store.close();}
  });
  it('rejects an interrupted export rather than returning a partial file',async()=>{
    const {rows,...meta}=fixture(4);
    for(const format of ['md','json'] as const){
      const changed={meta,count:rows.length,revision:1,pages:async function*(){yield rows.slice(0,2);throw Error('RECORDING_STORAGE_EXPORT_CHANGED');}};
      await expect(exportFastCollection(changed,format,true,'Ozon')).rejects.toThrow('EXPORT_CHANGED');
      const short={meta,count:rows.length,revision:1,pages:async function*(){yield rows.slice(0,2);}};
      await expect(exportFastCollection(short,format,true,'Ozon')).rejects.toThrow('COUNT');
    }
  });
});
