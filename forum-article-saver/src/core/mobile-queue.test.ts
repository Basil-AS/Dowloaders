import {it,expect} from 'vitest';
import {collectionMode,mergeMobileOzon,nextMobileCandidate} from './mobile-queue';
const p=(sku:string,position=1)=>({sku,url:'https://www.ozon.ru/product/test-'+sku+'/?tracking=private',position});
it('uses guided by default on real Android, preserving desktop automatic mode',()=>{
  expect(collectionMode(true,undefined)).toBe('guided');
  expect(collectionMode(true,'auto')).toBe('auto');
  expect(collectionMode(false,'guided')).toBe('auto');
});
it('keeps Ozon discovered cards durable, unique and strips tracking; completes only recorded SKUs',()=>{
  const first=mergeMobileOzon([], [p('12345'),p('12346'),p('12345'),{sku:'666',url:'https://evil.test/product/test-666/',position:1}],[]);
  expect(first.candidates.map(c=>c.sku)).toEqual(['12345','12346']);
  expect(first.candidates[0]?.url).not.toContain('tracking');
  const second=mergeMobileOzon(first.candidates,[p('12347')],['12345']);
  expect(second.candidates.map(c=>c.sku)).toEqual(['12346','12347']);
  expect(mergeMobileOzon([], [p('12345'),p('12346')],[],1).candidates).toHaveLength(1);
});
it('chooses only a pending same-market item, not the current card or a failed/finished task',()=>{
  const url=(id:string)=>'https://www.wildberries.ru/catalog/'+id+'/detail.aspx';
  expect(nextMobileCandidate('Wildberries',[
    {url:'https://example.test/catalog/123456/detail.aspx',kind:'product'},
    {url:url('111111'),kind:'product',state:'done'},
    {url:url('222222'),kind:'product',state:'failed'},
    {url:url('333333'),kind:'product'},
    {url:url('444444'),kind:'product'},
  ],url('333333')+'?tracking=private')?.url).toBe(url('444444'));
  expect(nextMobileCandidate('AliExpress',[{url:'https://aliexpress.ru/item/100500111111.html',kind:'product'},{url:'https://aliexpress.ru/store/123456',kind:'store'}],'https://www.aliexpress.ru/item/100500111111.html')?.kind).toBe('store');
});
