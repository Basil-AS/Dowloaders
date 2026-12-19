// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
vi.mock('wxt/browser',()=>({browser:{storage:{local:{get:vi.fn(async()=>({}))}}}}));
import {RecordingStore} from './recording-store';
import {describeAli,formatAli,formatAliFile,type AliProduct,type AliSeller} from './aliexpress';
import type {AliSession,AliTask} from './aliexpress-session';
import {summarizeAli,type AliRecordingMeta} from './aliexpress-session-model';
import {collectionFilename} from './collection-filename';
import {exportAliRecordingPages} from './ali-recording-export';

const key='aliSession',stamp='2025-01-01T10:00:00Z';
const seller=(i:number):AliSeller=>({
  storeId:String(1000+i),url:'https://aliexpress.ru/store/'+(1000+i),sellerId:null,name:'Example shop '+i,aliases:[],
  official:false,top:null,topDescription:null,joinedAt:i%2?'2020-01-01':null,ageDays:null,tenureText:null,countryCode:null,
  sellerRatingPercent:i%2?99:null,productRating:null,deliveredOrders:i,ordersPeriodText:null,reviewsCount:0,reviewsLabel:null,
  subscribers:null,productCount:null,averageShippingDays:null,ratingsDistribution:[],capturedAt:stamp,
});
const product=(i:number):AliProduct=>{
  const id=String(1000000000+Math.floor(i/2)),skuId=String(9000000000+i);
  return {id,skuId,url:'https://aliexpress.ru/item/'+id+'.html?sku_id='+skuId,title:'Example '+i,capturedAt:stamp,
    source:i%3?'product':'listing',currency:'RUB',price:i,couponPrice:null,originalPrice:null,discountPercent:null,couponAmount:null,
    couponTerms:null,promotionText:null,promoRemainingText:null,stockCount:null,stockSource:null,customsPayment:null,customsApproximate:null,
    unitText:null,rating:null,ordersCount:0,ordersApproximate:false,ordersText:null,reviewCount:0,reviewCountApproximate:false,
    ratingsDistribution:[],coupons:[],brand:null,description:i%3===2?'Example details':null,
    characteristics:i%3===2?[{name:'Color',value:'Blue'}]:[],selectedOptions:[],breadcrumbs:['Example category','Group '+(i%2)],deliveries:[],storeId:null};
};
const fixture=(n:number,sellerCount=Math.min(n,130)):AliSession=>({
  id:'ali-fixture',active:false,paused:false,startedAt:stamp,stoppedAt:stamp,includeListing:true,lastError:'TIMEOUT',
  products:Array.from({length:n},(_,i)=>product(i)),sellers:Array.from({length:sellerCount},(_,i)=>seller(i)),
  tasks:[...Array.from({length:Math.min(n,259)},(_,i):AliTask=>({url:product(i).url,kind:'product',state:i%3===0?'pending':i%3===1?'done':'failed',tabId:100+i,...(i%3===2?{error:'TIMEOUT'}:{})})),
    ...Array.from({length:sellerCount},(_,i):AliTask=>({url:seller(i).url,kind:'store',state:'done',tabId:null}))],
});
const open=async(store:RecordingStore,source:AliSession)=>
  (await store.openCollections<AliRecordingMeta>(key,[{name:'products'},{name:'sellers'},{name:'tasks',optional:true}],source.id))!;
const filename=(source:AliSession,format:'json'|'md',ru:boolean)=>collectionFilename({site:'AliExpress',items:source.products.map(describeAli),sellers:source.sellers,startedAt:source.startedAt},format,ru);

describe('paged AliExpress workspace export',()=>{
  it.each([100,1000,10000])('preserves %i products, SKU variants, seller fields and queue summary with bounded ordered reads',async(n)=>{
    const source=fixture(n),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const view=await open(store,source);
      const full=vi.spyOn(store,'read'),getAll=vi.spyOn(IDBIndex.prototype,'getAll');
      try{
        const result=await exportAliRecordingPages(view,'json',true);
        const expected=JSON.parse(await (await formatAliFile(source.products,source.sellers,'json',summarizeAli(source)) as Blob).text());
        const actual=JSON.parse(await result.data.text());
        expect(actual.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        delete actual.exportedAt;delete expected.exportedAt;
        expect(actual).toEqual(expected);
        expect(result.name).toBe(filename(source,'json',true));
        expect(actual.products).toHaveLength(n);expect(actual.sellers).toHaveLength(source.sellers.length);
        expect(result.countManifest).toMatchObject({primary:{expected:n,written:n},arrays:[
          {key:'sellers',expected:source.sellers.length,written:source.sellers.length},
          {key:'sellerMissingFields',expected:source.sellers.length,written:source.sellers.length},
        ],scope:'market:aliexpress',revision:view.revision});
        expect(result.countManifest?.primary.written).toBe(actual.products.length);
        expect(result.countManifest?.arrays.map(a=>a.written)).toEqual([actual.sellers.length,actual.sellerMissingFields.length]);
        expect(actual.products.map((p:AliProduct)=>p.skuId)).toEqual(source.products.map(p=>p.skuId));
        expect(actual.collection).toMatchObject({discovered:n,productsRead:n-Math.ceil(n/3),productsComplete:Math.floor(n/3),productsPartial:Math.floor((n+1)/3),storesRead:source.sellers.length});
        expect(actual.sellerMissingFields[0].missingFields).toContain('joinedAt');
        expect(actual.sellerMissingFields[0].missingFields).not.toContain('deliveredOrders');
        expect(actual.sellerMissingFields[0].missingFields).not.toContain('reviewsCount');
        expect(JSON.stringify(actual.collection)).not.toContain('tabId');
        expect(full).not.toHaveBeenCalled();
        expect(getAll).toHaveBeenCalledTimes(2*Math.ceil(n/128)+3*Math.ceil(source.sellers.length/128)+Math.ceil((source.tasks?.length??0)/128));
        expect(getAll.mock.calls.every(([range,limit])=>range instanceof IDBKeyRange&&typeof limit==='number'&&limit<=129)).toBe(true);
      }finally{full.mockRestore();getAll.mockRestore();}
    }finally{await store.close();}
  },30000);
  it.each([0,1,259])('preserves Markdown bytes, names and seller-only records (%i products)',async(n)=>{
    const source=fixture(n,2),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const view=await open(store,source);
      const result=await exportAliRecordingPages(view,'md',false);
      expect(await result.data.text()).toBe(formatAli(source.products,source.sellers,'md',summarizeAli(source)));
      expect(result.countManifest).toMatchObject({primary:{expected:n,written:n},arrays:[{key:'sellers',expected:source.sellers.length,written:source.sellers.length}],status:'stopped',scope:'market:aliexpress',revision:view.revision});
      expect(result.name).toBe(filename(source,'md',false));
      if(!n){
        const json=JSON.parse(await (await exportAliRecordingPages(view,'json',true)).data.text());
        expect(json.products).toEqual([]);expect(json.sellers).toEqual(source.sellers);
      }
    }finally{await store.close();}
  });
  it('accepts legacy recordings without tasks and reports the original empty queue summary',async()=>{
    const source=fixture(3);delete source.tasks;
    const store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const view=await open(store,source);
      expect(view.collection('tasks').count).toBe(0);
      const result=JSON.parse(await (await exportAliRecordingPages(view,'json',true)).data.text());
      expect(result.collection).toEqual(summarizeAli(source));
      expect(result.collection).toMatchObject({discovered:3,productsRead:2,productsComplete:1,productsPartial:1,storesRead:0,pending:0,failed:0,phase:'stopped'});
    }finally{await store.close();}
  });
  it('rejects stale views and empty recordings rather than substituting a replacement',async()=>{
    const source=fixture(259),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const old=await open(store,source);
      const latest=(await store.read<AliSession>(key))!;
      const changed:AliSession={...latest,paused:true};
      await store.commit(key,changed);
      await expect(exportAliRecordingPages(old,'json',true)).rejects.toThrow('EXPORT_CHANGED');
      const current=(await store.read<AliSession>(key))!;
      const cleared:AliSession={...current,products:[],sellers:[],tasks:[]};
      await store.commit(key,cleared);
      await expect(exportAliRecordingPages(await open(store,source),'md',true)).rejects.toThrow('EMPTY_RECORDING');
    }finally{await store.close();}
  });
  it('preserves the waiting, collecting, paused and stopped summary semantics',()=>{
    const s=fixture(1,0);s.active=true;s.includeListing=false;
    expect(summarizeAli(s).phase).toBe('waiting');
    s.tasks![0]!.enrich=true;
    expect(summarizeAli(s).phase).toBe('collecting');
    s.paused=true;expect(summarizeAli(s).phase).toBe('paused');
    s.active=false;expect(summarizeAli(s).phase).toBe('stopped');
  });
});
