// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {detectMarketplace,marketplaces,type MarketId} from './marketplaces';
import {UAE_MARKETS,uaeMarketFromUrl} from './retail-routes';
import {isOzonUrl,ozonSku} from './ozon-routes';
import {wbKind,wbPageKey} from './wildberries-routes';
describe('lightweight marketplace routing',()=>{
  const reference=(url?:string)=>(Object.keys(marketplaces) as MarketId[]).find(id=>marketplaces[id].matches(url))??null;
  it('keeps registry coverage and route priority for all retail domains',()=>{
    for(const id of Object.keys(UAE_MARKETS) as (keyof typeof UAE_MARKETS)[]){
      for(const host of UAE_MARKETS[id].hosts){
        for(const suffix of ['/', '/example?q=fixture','/search','/product/123']){
          const url='https://'+host+suffix;
          expect(uaeMarketFromUrl(url)).toBe(id);
          expect(detectMarketplace(url)).toBe(reference(url));
          expect(detectMarketplace(url)).toBe(id);
        }
        for(const url of ['http://'+host,'https://'+host+'.example.test','https://fixture@'+host,'https://'+host+':8443']){
          expect(detectMarketplace(url)).toBeNull();
        }
      }
    }
  });
  it.each([
    ['https://www.ozon.ru/product/example-123456/','ozon'],
    ['https://ozon.ru/search/?text=example','ozon'],
    ['https://aliexpress.ru/item/1005001234567890.html','ali'],
    ['https://aliexpress.ru/store/123456','ali'],
    ['https://aliexpress.ru/wholesale','ali'],
    ['https://www.wildberries.ru/catalog/123456/detail.aspx','wb'],
    ['https://wildberries.ru/catalog/0/search.aspx','wb'],
    ['https://wildberries.ru/seller/123456','wb'],
    ['https://example.test/ozon.ru',null],
    ['https://ozon.ru.example.test/product/123456/',null],
    ['https://aliexpress.ru/',null],
    ['https://www.wildberries.ru/',null],
    ['https://wildberries.ru:8443/catalog/123456/detail.aspx',null],
    ['http://www.ozon.ru/',null],['not a URL',null],['',null],
  ] as const)('preserves %s => %s',(url,id)=>{
    expect(detectMarketplace(url)).toBe(id);
    expect(detectMarketplace(url)).toBe(reference(url));
  });
  it('preserves canonical identities and legacy undefined detection',()=>{
    expect(detectMarketplace(undefined)).toBeNull();
    expect(isOzonUrl('https://www.ozon.ru/product/123456/')).toBe(true);
    expect(ozonSku('https://www.ozon.ru/product/item-123456/?ref=example')).toBe('123456');
    expect(wbKind('https://wildberries.ru/catalog/123456/detail.aspx')).toBe('product');
    expect(wbPageKey('https://wildberries.ru/catalog/123456/detail.aspx?ref=example')).toBe('https://www.wildberries.ru/catalog/123456/detail.aspx');
  });
});
