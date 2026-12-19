// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
vi.mock('wxt/browser',()=>({browser:{storage:{local:{get:vi.fn(async()=>({}))}}}}));
import {prepareAliExport} from './ali-export';
import {prepareWbExport} from './wb-export';
import type {AliCapture,AliSeller} from './aliexpress';
import type {WbCapture,WbSeller} from './wildberries';

const aliSeller:AliSeller={storeId:'ali-1',url:'https://aliexpress.ru/store/ali-1',sellerId:null,name:'Shop',aliases:[],official:false,top:null,topDescription:null,joinedAt:null,ageDays:null,tenureText:null,countryCode:null,sellerRatingPercent:null,productRating:null,deliveredOrders:null,ordersPeriodText:null,reviewsCount:null,reviewsLabel:null,subscribers:null,productCount:null,averageShippingDays:null,ratingsDistribution:[],capturedAt:'2026-01-01T00:00:00Z'};
const wbSeller:WbSeller={id:'wb-1',url:'https://www.wildberries.ru/seller/1',name:'Shop',rating:null,ratingsCount:null,soldCount:null,buyoutPercent:null,tenure:null,premium:false,source:'store'};

describe('direct provider JSON export manifests',()=>{
  it('reports AliExpress seller arrays only after matching the written JSON arrays',async()=>{
    const capture={kind:'store',pageKey:'store:1',products:[],sellers:[aliSeller]} as AliCapture;
    const result=await prepareAliExport(capture,'json',true);
    const data=JSON.parse(await (result.data as Blob).text());
    expect(data.sellers).toEqual([aliSeller]);
    expect(data.sellerMissingFields).toHaveLength(1);
    expect(result.countManifest).toMatchObject({primary:{key:'products',expected:0,written:0},arrays:[
      {key:'sellers',expected:1,written:1},{key:'sellerMissingFields',expected:1,written:1},
    ],scope:'market:aliexpress'});
  });
  it('reports Wildberries seller arrays only after matching the written JSON array',async()=>{
    const capture={kind:'store',pageKey:'store:1',catalog:null,products:[],sellers:[wbSeller]} as WbCapture;
    const result=await prepareWbExport(capture,'json',true);
    const data=JSON.parse(await (result.data as Blob).text());
    expect(data.sellers).toEqual([wbSeller]);
    expect(result.countManifest).toMatchObject({primary:{key:'products',expected:0,written:0},arrays:[
      {key:'sellers',expected:1,written:1},
    ],scope:'market:wildberries'});
  });
  it('does not attach JSON counts to Markdown exports',async()=>{
    const capture={kind:'store',pageKey:'store:1',products:[],sellers:[aliSeller]} as AliCapture;
    const result=await prepareAliExport(capture,'md',true);
    expect(result).not.toHaveProperty('countManifest');
  });
});
