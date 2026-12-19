// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
vi.mock('wxt/browser',()=>({browser:{storage:{local:{get:vi.fn(async()=>({}))}}}}));
import {OzonStore} from './ozon-store';
import type {OzonSession} from './ozon-session';
import type {OzonProduct,OzonSeller} from './ozon';
import {prepareOzonRecording} from './ozon-export';
import {exportOzonRecordingPages} from './ozon-recording-export';
const stamp='2025-01-01T10:00:00Z',shop=(name:string,url:string|null=null,sellerId:string|null=null):OzonSeller=>({name,url,sellerId,rating:null,orders:null,tenure:null});
const sku=(i:number)=>String(500000001+i);
const product=(i:number):OzonProduct=>({
  sku:sku(i),title:'Example '+i,url:'https://ozon.ru/product/item-'+sku(i)+'/',capturedAt:stamp,
  parserVersion:i%3===0?undefined:i%2?'fixture-1':'fixture-2',currency:'RUB',cardPrice:100,cardPriceLabel:'Card',price:120,
  originalPrice:null,available:i%3===0?null:i%3===1,rating:5,reviewCount:2,brand:null,description:null,composition:null,characteristics:[],
  detailsStatus:i%3===0?'deferred':i%3===1?'observed':'unconfirmed',
  seller:i%5===0?shop('Example','https://ozon.ru/seller/example-1/'):i%5===1?shop('Example','https://ozon.ru/seller/conflict-2/'):i%5===2?shop('Example'):null,
  variants:i===0?[{aspect:'Color',value:'Blue',sku:sku(1),price:99,available:true,selected:false},{aspect:'Color',value:'Red',sku:'999999999',price:100,available:null,selected:false}]:[],
  categoryPath:['Example category','Group '+(i%2)],
  captureSource:i%2?{kind:'listing',listingType:'category',listingUrl:'https://ozon.ru/category/example-1/',position:i,observedAt:stamp}:undefined,
});
const fixture=(n:number,profiles=true):OzonSession=>({
  id:'ozon-fixture',active:false,startedAt:stamp,stoppedAt:stamp,lastError:'TIMEOUT',listingEnabled:true,recordingScope:'listing',
  products:Array.from({length:n},(_,i)=>product(i)),
  ...(profiles?{sellers:[shop('Verified','https://ozon.ru/seller/example-1/','101'),shop('Conflict A','https://ozon.ru/seller/conflict-2/','201'),shop('Conflict B','https://ozon.ru/seller/conflict-2/','202'),shop('Example')]}:{}),
  listingStats:{attempted:2,added:1,failed:1,discovered:n+3},listingFailedSkus:['900','900'],
  listingQueue:[{sessionId:'ozon-fixture',sku:'901',url:'https://ozon.ru/product/item-901/',listingUrl:'https://ozon.ru/category/example-1/',listingType:'category',position:1,tabId:1}],
  mobileCandidates:[{sku:'901',url:'https://ozon.ru/product/item-901/',position:1},{sku:'902',url:'https://ozon.ru/product/item-902/',position:2}],
});
describe('paged Ozon full workspace export',()=>{
  it.each([100,1000,10000])('preserves %i full cards, identities and audit output with bounded ordered reads',async(n)=>{
    const source=fixture(n),store=new OzonStore(async()=>source,crypto.randomUUID());
    try{
      const view=(await store.openCollections(source.id))!,full=vi.spyOn(store,'read'),getAll=vi.spyOn(IDBIndex.prototype,'getAll');
      try{
        const result=await exportOzonRecordingPages(view,'json',true),expected=await prepareOzonRecording(source,'json',true);
        const actual=JSON.parse(await result.data.text()),baseline=JSON.parse(await (expected.data as Blob).text());
        delete actual.exportedAt;delete baseline.exportedAt;
        expect(actual).toEqual(baseline);expect(result.name).toBe(expected.name);
        expect(actual.products).toHaveLength(n);
        expect(result.countManifest).toMatchObject({primary:{expected:n,written:n},arrays:[{key:'sellers',expected:actual.sellers.length,written:actual.sellers.length}],scope:'market:ozon:listing',revision:view.revision});
        expect(result.countManifest?.primary.written).toBe(actual.products.length);
        expect(result.countManifest?.arrays[0]?.written).toBe(actual.sellers.length);
        expect(actual.products[0].sellerId).toBe('seller-id:101');
        expect(actual.products[1].sellerId).toBe('url:https://ozon.ru/seller/conflict-2/');
        expect(actual.products[2].sellerId).not.toBe(actual.products[7].sellerId);
        expect(actual.collection).toMatchObject({pending:2,pendingSkus:['901','902'],failedCount:1,collectedCount:n,fullCatalogCoverage:'unknown'});
        expect(actual.consistency.variantSkusWithoutOwnRecord).toBe(1);
        expect(actual.consistency.unresolvedVariantPriceDifferences[0]).toMatchObject({parentSku:sku(0),variantSku:sku(1),basis:'unknown'});
        expect(JSON.stringify(actual.collection)).not.toContain('tabId');
        expect(full).not.toHaveBeenCalled();
        expect(getAll).toHaveBeenCalledTimes(3*Math.ceil(n/128)+2*Math.ceil((source.sellers?.length??0)/128)+2);
        expect(getAll.mock.calls.every(([range,limit])=>range instanceof IDBKeyRange&&typeof limit==='number'&&limit<=129)).toBe(true);
      }finally{full.mockRestore();getAll.mockRestore();}
    }finally{await store.close();}
  },30000);
  it.each([0,1,259])('preserves exact Markdown and filename including seller-only exports (%i products)',async(n)=>{
    const source=fixture(n),store=new OzonStore(async()=>source,crypto.randomUUID());
    try{
      const view=(await store.openCollections(source.id))!,result=await exportOzonRecordingPages(view,'md',false),expected=await prepareOzonRecording(source,'md',false);
      expect(await result.data.text()).toBe(expected.data);expect(result.name).toBe(expected.name);
      const sellers=result.countManifest?.arrays[0];
      expect(sellers?.expected).toBeGreaterThan(0);
      expect(sellers?.written).toBe(sellers?.expected);
      expect(result.countManifest).toMatchObject({primary:{expected:n,written:n},status:'stopped',scope:'market:ozon:listing',revision:view.revision});
      if(!n){
        const value=JSON.parse(await (await exportOzonRecordingPages((await store.openCollections(source.id))!,'json',true)).data.text());
        expect(value.products).toEqual([]);expect(value.sellers).toHaveLength(4);
      }
    }finally{await store.close();}
  });
  it('handles absent optional arrays in legacy recordings',async()=>{
    const source=fixture(3,false);delete source.listingQueue;delete source.mobileCandidates;
    const store=new OzonStore(async()=>source,crypto.randomUUID());
    try{
      const value=JSON.parse(await (await exportOzonRecordingPages((await store.openCollections(source.id))!,'json',true)).data.text());
      expect(value.collection.pending).toBe(0);expect(value.collection.pendingSkus).toEqual([]);
      expect(value.products[0].sellerId).toBe('url:https://ozon.ru/seller/example-1/');
      expect(value.products).toHaveLength(3);
    }finally{await store.close();}
  });
  it('rejects stale views and empty recordings',async()=>{
    const source=fixture(259),store=new OzonStore(async()=>source,crypto.randomUUID());
    try{
      const old=(await store.openCollections(source.id))!,current=(await store.read())!;
      const changed:OzonSession={...current,paused:true};
      await store.commit(current,changed);
      await expect(exportOzonRecordingPages(old,'json',true)).rejects.toThrow('EXPORT_CHANGED');
      const cleared:OzonSession={...changed,products:[],sellers:[],listingQueue:[],mobileCandidates:[]};
      await store.commit(changed,cleared);
      await expect(exportOzonRecordingPages((await store.openCollections(source.id))!,'md',true)).rejects.toThrow('EMPTY_RECORDING');
    }finally{await store.close();}
  });
});
