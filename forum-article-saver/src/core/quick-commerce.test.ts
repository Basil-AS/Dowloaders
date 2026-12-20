import {describe,it,expect} from 'vitest';
import {quickCommerceSnapshot,quickCommerceText} from './quick-commerce';
const doc=(html:string)=>new DOMParser().parseFromString('<main>'+html+'</main>','text/html');
const tile=(id:string,title:string,price:string)=>'<div class="tile-root"><a href="/product/example-'+id+'/"><span class="tsBody500Medium">'+title+'</span></a><span class="tsHeadline500Medium">'+price+'</span></div>';
describe('quick commerce copy',()=>{
  it('only reads current primary listing, preserves observed price and removes duplicate/recommended cards',()=>{
    const html='<div data-widget="searchResultsV2">'+tile('123456789','Example','от 900 ₽')+tile('123456789','Duplicate','999 ₽')+tile('123456791','Second','500 ₽')+'<section data-widget="recommendation">'+tile('123456790','Recommendation','800 ₽')+'</section></div>';
    const r=quickCommerceSnapshot(doc(html),'https://www.ozon.ru/search/?text=sample','listing',true);
    expect(r).toEqual({market:'ozon',kind:'listing',count:2,text:'Example — от 900 ₽\nSecond — 500 ₽'});
  });
  it('rejects unsupported routes and never substitutes listing for a product',()=>{
    const d=doc('');
    expect(quickCommerceSnapshot(d,'https://www.ozon.ru/product/example-123456789/','listing',true)).toBeNull();
    expect(quickCommerceSnapshot(d,'https://www.ozon.ru/search/?text=sample','product',true)).toBeNull();
    expect(quickCommerceSnapshot(d,'https://example.test/','listing',true)).toBeNull();
    expect(quickCommerceSnapshot(d,'https://www.ozon.ru/search/?text=sample','listing',true)).toMatchObject({count:0,text:''});
  });
  it('preserves price semantics, does not invent currency or missing price, and includes only product URL on card',()=>{
    expect(quickCommerceText([{title:'Sample',url:'https://example.test/item',price:12.5,currency:'AED'}],'product',false)).toBe('Sample — 12.5 AED\nhttps://example.test/item');
    expect(quickCommerceText([{name:'Sample',url:'https://example.test/item',listingPrice:100,listingPriceBasis:'minimum',currency:'RUB'}],'listing',true)).toBe('Sample — от 100 ₽');
    expect(quickCommerceText([{name:'Sample',url:'https://example.test/item',cardPrice:100,currency:'RUB'}],'product',true)).toContain('100 ₽ (с картой)');
    expect(quickCommerceText([{name:'Sample',url:'https://example.test/item'}],'listing',true)).toBe('Sample — цена не указана');
    expect(quickCommerceText([{name:'Sample',url:'https://example.test/item',displayedPrice:3000,displayedPriceLabel:'3 000 ₽',displayedPriceBasis:'ya_pay',currency:'RUB'}],'listing',true)).toBe('Sample — 3 000 ₽ (с Яндекс Пэй)');
    expect(quickCommerceText([{name:'Sample',url:'https://example.test/item',walletPrice:100,currency:'RUB'}],'product',true)).toContain('100 ₽ (WB Кошелёк)');
    expect(quickCommerceText([{name:'Sample',url:'https://example.test/item',couponPrice:100,currency:'RUB'}],'product',true)).toContain('100 ₽ (с купоном)');
    expect(quickCommerceText([{name:'Sample',url:'https://example.test/item',cardPrice:100,cardPriceLabel:'100 ₽',currency:'RUB'}],'product',true)).toContain('100 ₽ (с картой)');

  });
});
