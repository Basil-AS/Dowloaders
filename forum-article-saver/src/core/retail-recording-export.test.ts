// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
import {RecordingStore} from './recording-store';
import type {UaeProduct} from './uae-marketplaces';
import type {UaeSession,UaeTask} from './uae-session-model';
import type {RetailRecordingMeta} from './retail-json-export';
import {exportRetailRecordingPages} from './retail-recording-export';
import {retailRecordingCapture,prepareRetailExport} from './retail-export';
import {moscowDate,type ExchangeRates} from './exchange-rates';

const key='uaeSession:emax',stamp='2026-01-01T00:00:00Z';
const product=(i:number):UaeProduct=>({
  sku:String(100000+i),name:'Example '+(i%3),url:'https://example.test/product/'+i,price:i,currency:'AED',
  originalPrice:null,availability:null,brand:null,description:i%2?'Example details':null,
  image:null,rating:null,reviewCount:null,specifications:{Color:'Blue'},source:i%2?'product':'listing',
});
const fixture=(n:number):UaeSession=>({id:'retail-fixture',market:'emax',active:false,paused:false,
  startedAt:stamp,stoppedAt:stamp,sourceTabId:1,sourceUrl:'https://example.test/list',products:Array.from({length:n},(_,i)=>product(i)),
  tasks:Array.from({length:Math.min(n,257)},(_,i)=>({key:String(i),url:product(i).url,title:'Example '+i,
    state:i%3===0?'pending':i%3===1?'done':'failed',discoveredAt:stamp,...(i%3===2?{error:'DETAILS_MISSING'}:{})})),
  nextRequestAt:0,consecutiveFailures:0,lastError:null});
const open=async(store:RecordingStore,source:UaeSession)=>{
  const view=(await store.openCollections<RetailRecordingMeta>(key,[{name:'products'},{name:'tasks'}],source.id))!;
  return {products:view.collection<UaeProduct>('products'),tasks:view.collection<UaeTask>('tasks')};
};

describe('paged full retail exports',()=>{
  it('returns a verified manifest for direct-page JSON after serialization and none for Markdown',async()=>{
    const source=fixture(3),page=retailRecordingCapture(source)!;
    const json=await prepareRetailExport(page,'json',true);
    const parsed=JSON.parse(await (json.data as Blob).text());
    expect(json.countManifest).toMatchObject({primary:{key:'products',expected:3,written:3},arrays:[],scope:'emax:listing',revision:page.observedAt});
    expect(json.countManifest).not.toHaveProperty('status');
    expect(json.countManifest?.primary.written).toBe(parsed.products.length);
    const md=await prepareRetailExport(page,'md',true);
    expect(md).not.toHaveProperty('countManifest');
  });
  it.each([100,1000,10000])('preserves %i products, full coverage, task errors and filename with bounded IndexedDB reads',async(n)=>{
    const source=fixture(n),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      await store.summary(key); // legacy import is not part of this read bound
      const {products,tasks}=await open(store,source);
      const full=vi.spyOn(store,'read'),getAll=vi.spyOn(IDBIndex.prototype,'getAll');
      try{
        const result=await exportRetailRecordingPages(products,tasks,'json',true);
        const expected=await prepareRetailExport(retailRecordingCapture(source)!,'json',true,source);
        const actual=JSON.parse(await result.data.text());
        expect(actual).toEqual(JSON.parse(await (expected.data as Blob).text()));
        expect(result.name).toBe(expected.name);
        expect(actual.products).toHaveLength(n);
        expect(result.countManifest).toMatchObject({primary:{expected:n,written:n},status:'stopped',scope:`retail:${source.market}${source.mode?':'+source.mode:''}`,revision:products.revision});
        expect(result.countManifest?.primary.written).toBe(actual.products.length);
        expect(result.countManifest?.arrays).toEqual([]);
        expect(result.countManifest?.primary.written).toBe(actual.collection.discovered);
        expect(JSON.stringify(result.countManifest)).not.toContain('example.test');
        expect(actual).not.toHaveProperty('sourceTabId');
        expect(full).not.toHaveBeenCalled();
        expect(getAll).toHaveBeenCalledTimes(Math.ceil(n/128)+Math.ceil(source.tasks.length/128));
        expect(getAll.mock.calls.every(([range,limit])=>range instanceof IDBKeyRange&&typeof limit==='number'&&limit<=129)).toBe(true);
      }finally{full.mockRestore();getAll.mockRestore();}
    }finally{await store.close();}
  },30000);
  it.each([[true,'md'],[false,'md'],[true,'txt'],[false,'txt']] as const)('exports complete Markdown/TXT bytes and filenames (ru=%s format=%s)',async(ru,format)=>{
    const source=fixture(259),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const {products,tasks}=await open(store,source);
      const result=await exportRetailRecordingPages(products,tasks,format,ru);
      const expected=await prepareRetailExport(retailRecordingCapture(source)!,format,ru,source);
      expect(await result.data.text()).toBe(expected.data);
      expect(result.countManifest).toMatchObject({primary:{expected:259,written:259},arrays:[],status:'stopped',scope:'retail:emax',revision:products.revision});
      expect(result.name).toBe(expected.name);
      expect(result.name.endsWith('.'+format)).toBe(true);
      expect(result.data.type).toBe(format==='txt'?'text/plain;charset=utf-8':'text/markdown;charset=utf-8');
    }finally{await store.close();}
  });
  it('keeps rate source and date through paged JSON and Markdown exports',async()=>{
    const now=new Date().toISOString(),source={...fixture(2),startedAt:now,stoppedAt:now},store=new RecordingStore(async()=>source,crypto.randomUUID());
    const date=moscowDate(),rates:ExchangeRates={rates:{AED:24.5},effectiveDate:date,requestDate:date,fetchedAt:Date.now(),source:'cbr'};
    try{
      const {products,tasks}=await open(store,source);
      const json=JSON.parse(await (await exportRetailRecordingPages(products,tasks,'json',true,rates)).data.text());
      expect(json.currencyConversion).toMatchObject({source:'cbr',effectiveDate:date,rates:{AED:24.5}});
      expect(json.products[1]).toMatchObject({price:1,currency:'AED',priceInRUBIndicative:24.5});
      const markdown=await (await exportRetailRecordingPages(products,tasks,'md',true,rates)).data.text();
      expect(markdown).toContain('Банк России · '+date);
      expect(markdown).toContain('Ориентировочно в рублях: ≈ 24,5 ₽');
    }finally{await store.close();}
  });
  it('does not attach a current FX rate to a historical recording',async()=>{
    const source=fixture(1),store=new RecordingStore(async()=>source,crypto.randomUUID());
    const date=moscowDate(),rates:ExchangeRates={rates:{AED:24.5},effectiveDate:date,requestDate:date,fetchedAt:Date.now(),source:'cbr'};
    try{
      const {products,tasks}=await open(store,source);
      const json=JSON.parse(await (await exportRetailRecordingPages(products,tasks,'json',true,rates)).data.text());
      expect(json).not.toHaveProperty('currencyConversion');
      expect(json.products[0]).not.toHaveProperty('priceInRUBIndicative');
    }finally{await store.close();}
  });
  it('rejects mixed revisions, changes during iteration and empty data',async()=>{
    const source=fixture(259),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const old=await open(store,source);
      const current=(await store.read<UaeSession>(key))!;
      const paused:UaeSession={...current,paused:true};
      await store.commit(key,paused);
      const next=await open(store,source);
      await expect(exportRetailRecordingPages(old.products,next.tasks,'json',true)).rejects.toThrow('EXPORT_CHANGED');
      const changing={...next.products,pages:async function*(){
        for await(const page of next.products.pages()){
          yield page;
          const saved=(await store.read<UaeSession>(key))!;
          const changed:UaeSession={...saved,paused:!saved.paused};
          await store.commit(key,changed);
        }
      }};
      await expect(exportRetailRecordingPages(changing,next.tasks,'md',true)).rejects.toThrow('EXPORT_CHANGED');
      const latest=(await store.read<UaeSession>(key))!;
      const cleared:UaeSession={...latest,products:[],tasks:[]};
      await store.commit(key,cleared);
      const empty=await open(store,source);
      await expect(exportRetailRecordingPages(empty.products,empty.tasks,'json',true)).rejects.toThrow('EMPTY_RECORDING');
    }finally{await store.close();}
  });
});
