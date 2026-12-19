// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
vi.mock('wxt/browser',()=>({browser:{storage:{local:{get:vi.fn(async()=>({}))}}}}));
import {RecordingStore} from './recording-store';
import {describeWb,formatWb,formatWbFile,wbProductUrl,wbStoreUrl,type WbProduct,type WbSeller} from './wildberries';
import type {WbSession,WbTask} from './wildberries-session';
import {summarizeWb,type WbRecordingMeta} from './wildberries-session-model';
import {collectionFilename} from './collection-filename';
import {exportWbRecordingPages} from './wb-recording-export';

const key='wbSession',stamp='2025-01-01T10:00:00Z';
const seller=(i:number):WbSeller=>({id:String(1000+i),url:wbStoreUrl(String(1000+i)),name:'Example shop '+i,rating:4.8,ratingsCount:i,soldCount:null,buyoutPercent:null,tenure:null,premium:false,source:i%2?'store':'card'});
const product=(i:number):WbProduct=>({
  market:'Wildberries',id:String(500000001+i),url:wbProductUrl(String(500000001+i)),title:'Example '+i,brand:null,source:i%3?'product':'listing',
  price:i%3?i:null,listingPrice:i,walletPrice:null,originalPrice:null,currency:'RUB',discountPercent:null,customsPayment:null,customsApproximate:null,
  sellerId:null,sellerName:null,sellerRating:null,rating:null,ratingsCount:null,questionsCount:null,delivery:null,warehouse:null,returnPolicy:null,
  description:i%3?'Example details':null,characteristics:[],detailsLevel:i%3===0?'listing':i%3===1?'summary':'expanded',
  categories:[{name:'Example category',url:'https://example.test/category'},{name:'Group '+(i%2),url:'https://example.test/group/'+(i%2)}],
  brandUrl:null,imageUrls:[],promotions:[],originalBadge:null,selectedOption:null,variantId:null,variants:[],observedAt:stamp,
});
const fixture=(n:number,sellerCount=Math.min(n,130)):WbSession=>({
  id:'wb-fixture',active:false,paused:false,startedAt:stamp,stoppedAt:stamp,includeListing:true,failures:1,lastError:'TIMEOUT',
  products:Array.from({length:n},(_,i)=>product(i)),sellers:Array.from({length:sellerCount},(_,i)=>seller(i)),
  tasks:Array.from({length:Math.min(n,259)},(_,i):WbTask=>({url:product(i).url,kind:'product',state:i%3===0?'pending':i%3===1?'done':'failed',tabId:100+i,...(i%3===2?{error:'TIMEOUT'}:{})})),
});
const open=async(store:RecordingStore,source:WbSession)=>
  (await store.openCollections<WbRecordingMeta>(key,[{name:'products'},{name:'sellers'},{name:'tasks'}],source.id))!;
const filename=(source:WbSession,format:'json'|'md',ru:boolean)=>collectionFilename({site:'Wildberries',items:source.products.map(describeWb),sellers:source.sellers,startedAt:source.startedAt},format,ru);

describe('paged Wildberries workspace export',()=>{
  it.each([100,1000,10000])('preserves %i products, sellers and queue summary with bounded ordered reads',async(n)=>{
    const source=fixture(n),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const view=await open(store,source);
      const full=vi.spyOn(store,'read'),getAll=vi.spyOn(IDBIndex.prototype,'getAll');
      try{
        const result=await exportWbRecordingPages(view,'json',true);
        const expected=JSON.parse(await (await formatWbFile(source.products,source.sellers,'json',summarizeWb(source)) as Blob).text());
        const actual=JSON.parse(await result.data.text());
        expect(actual.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        delete actual.exportedAt;delete expected.exportedAt;
        expect(actual).toEqual(expected);
        expect(result.name).toBe(filename(source,'json',true));
        expect(actual.products).toHaveLength(n);expect(actual.sellers).toHaveLength(source.sellers.length);
        expect(result.countManifest).toMatchObject({primary:{expected:n,written:n},arrays:[{key:'sellers',expected:source.sellers.length,written:source.sellers.length}],scope:'market:wildberries',revision:view.revision});
        expect(result.countManifest?.primary.written).toBe(actual.products.length);
        expect(result.countManifest?.arrays[0]?.written).toBe(actual.sellers.length);
        expect(JSON.stringify(actual.collection)).not.toContain('tabId');
        expect(full).not.toHaveBeenCalled();
        expect(getAll).toHaveBeenCalledTimes(2*Math.ceil(n/128)+2*Math.ceil(source.sellers.length/128)+Math.ceil(source.tasks.length/128));
        expect(getAll.mock.calls.every(([range,limit])=>range instanceof IDBKeyRange&&typeof limit==='number'&&limit<=129)).toBe(true);
      }finally{full.mockRestore();getAll.mockRestore();}
    }finally{await store.close();}
  },30000);
  it.each([0,1,259])('preserves Markdown bytes and names including seller-only data (%i products)',async(n)=>{
    const source=fixture(n,2),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const view=await open(store,source);
      const result=await exportWbRecordingPages(view,'md',false);
      expect(await result.data.text()).toBe(formatWb(source.products,source.sellers,'md',summarizeWb(source)));
      expect(result.countManifest).toMatchObject({primary:{expected:n,written:n},arrays:[{key:'sellers',expected:source.sellers.length,written:source.sellers.length}],status:'stopped',scope:'market:wildberries',revision:view.revision});
      expect(result.name).toBe(filename(source,'md',false));
      if(!n){
        const json=JSON.parse(await (await exportWbRecordingPages(view,'json',true)).data.text());
        expect(json.products).toEqual([]);expect(json.sellers).toEqual(source.sellers);
      }
    }finally{await store.close();}
  });
  it('rejects stale views and empty recordings rather than substituting a replacement',async()=>{
    const source=fixture(259),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const old=await open(store,source);
      const latest=(await store.read<WbSession>(key))!;
      const changed:WbSession={...latest,paused:true};
      await store.commit(key,changed);
      await expect(exportWbRecordingPages(old,'json',true)).rejects.toThrow('EXPORT_CHANGED');
      const current=(await store.read<WbSession>(key))!;
      const cleared:WbSession={...current,products:[],sellers:[],tasks:[]};
      await store.commit(key,cleared);
      await expect(exportWbRecordingPages(await open(store,source),'md',true)).rejects.toThrow('EMPTY_RECORDING');
    }finally{await store.close();}
  });
});
