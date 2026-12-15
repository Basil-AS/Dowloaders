import {afterEach,describe,it,expect,vi} from 'vitest';
import {fetchUaeProduct} from './uae-listing-content';

afterEach(()=>vi.unstubAllGlobals());
describe('UAE detail queue request guard',()=>{
  it('stops on 429 and returns a pause signal without reading a challenge as product data',async()=>{
    vi.stubGlobal('location',{protocol:'https:',origin:'https://www.noon.com',href:'https://www.noon.com/uae-en/electronics-and-mobiles/computers-new/laptops/'});
    const fetch=vi.fn().mockResolvedValue({status:429,headers:new Headers(),url:'https://www.noon.com/uae-en/p/laptop/',text:async()=>''});vi.stubGlobal('fetch',fetch);
    const result=await fetchUaeProduct('https://www.noon.com/uae-en/p/laptop/','noon');
    expect(result).toMatchObject({status:429,blocked:true,error:'SITE_BLOCKED'});expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('pauses on Amazon service error pages such as the live 503 response',async()=>{
    vi.stubGlobal('location',{protocol:'https:',origin:'https://www.amazon.ae',href:'https://www.amazon.ae/s?k=laptops'});
    const fetch=vi.fn().mockResolvedValue({status:503,headers:new Headers(),url:'https://www.amazon.ae/dp/B0C1234XYZ/',text:async()=>''});vi.stubGlobal('fetch',fetch);
    const result=await fetchUaeProduct('https://www.amazon.ae/dp/B0C1234XYZ/','amazon');
    expect(result).toMatchObject({status:503,blocked:true,error:'SITE_UNAVAILABLE'});expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('never fetches a product URL from a different store',async()=>{
    vi.stubGlobal('location',{protocol:'https:',origin:'https://www.noon.com',href:'https://www.noon.com/uae-en/electronics-and-mobiles/computers-new/laptops/'});
    const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
    expect(await fetchUaeProduct('https://uae.sharafdg.com/product/laptop/','noon')).toMatchObject({error:'INVALID_PRODUCT_URL'});
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('Yandex queue identity and diagnostics',()=>{
  const origin='https://market.yandex.ru',id='900719925474099321',url=origin+'/card/sample/'+id;
  async function fetchCard(path:string,body:string){
    vi.stubGlobal('location',{protocol:'https:',origin,href:origin+'/search'});
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({status:200,ok:true,headers:new Headers({'content-type':'text/html'}),url:origin+path,text:async()=>body}));
    return fetchUaeProduct(url,'yandexmarket');
  }
  it('follows a slug change without changing the queue key, never a new card',async()=>{
    const body='<main><h1>Voucher</h1><div data-apiary-widget-name="@card/DefaultOffer" data-zone-data=\'{"oskuId":"'+id+'","marketSku":"200001","businessId":"300001"}\'></div></main>';
    expect(await fetchCard('/card/new/'+id,body)).toMatchObject({product:{url,sku:id}});
    expect(await fetchCard('/card/new/900719925474099322',body)).toMatchObject({error:'REDIRECT_MISMATCH'});
  });
  it('separates challenge, absent widget, and insufficient seller evidence',async()=>{
    expect(await fetchCard('/showcaptcha','')).toMatchObject({blocked:true,error:'SECURITY_CHECK'});
    expect(await fetchCard('/card/sample/'+id,'<main><h1>Example</h1></main>')).toMatchObject({error:'YANDEX_OFFER_MISSING'});
    const ld={'@type':'Product',url,name:'Voucher',sku:'200001',offers:{'@type':'Offer',price:100,priceCurrency:'RUB'}};
    expect(await fetchCard('/card/sample/'+id,'<script type="application/ld+json">'+JSON.stringify(ld)+'</script>')).toMatchObject({error:'YANDEX_OFFER_IDENTITY_MISSING'});
  });
});
