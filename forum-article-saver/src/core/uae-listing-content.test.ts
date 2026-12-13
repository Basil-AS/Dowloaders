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
