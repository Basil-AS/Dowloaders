import {quickCommerceSnapshot} from './quick-commerce';
import {describe,it,expect} from 'vitest';
import {readUaePage,scanUaeListing,uaeProductKey,uaeListingMarket,type UaeProduct} from './uae-marketplaces';
import {detectMarketplace} from './marketplaces';
import {mergeUaeCandidates,completeUaeTask,recordUaeVisit,type UaeSession} from './uae-session-model';
import {scanFastListing} from './fast-listing';

const origin='https://lavka.yandex.ru',listing=origin+'/search?text=example',product=origin+'/good/example-milk';
const doc=(html:string)=>new DOMParser().parseFromString(html,'text/html');
const data={type:'good',id:'example-1',deepLink:'example-milk',longTitle:'Молоко пример',amount:'930 мл',currentPrice:105,currentPriceSigned:'105 ₽',oldPrice:109,oldPriceSigned:'109 ₽',available:true,brand:'Example',description:'Пример описания',descriptionBlocks:[{title:'Полный состав',value:'Молоко нормализованное.',type:'text'},{title:'AI-состав',value:'Not the full ingredients',type:'aiIngredients'},{title:'Производитель, страна',value:'Example, Россия',type:'text'},{title:'Срок годности, условия хранения',value:'16 сут, от +1 °C до +3 °C',type:'text'}],options:{ingredients:{pfcTraits:[{title:'белки',id:'protein',measures:{per100g:'3',perPortion:'27,9'}}]}}};
const state=(values:unknown[])=>'<script id="storedehydratedstate-data" type="mime/invalid">'+JSON.stringify({products:{regular:values},currentAddress:{value:'private-address-fixture'},authContext:{token:'private-token-fixture'},cart:{products:['private-cart-fixture']}})+'</script>';
const card=(url:string,id='example-1',name='Моло\u00adко пример',price='105 ₽')=>'<div data-testid="product-id-'+id+'"><div data-testid="product-card"><a href="'+url+'"></a><h3>'+name+'</h3><span data-testid="price-text">'+price+'</span><span data-testid="price-old-text">109 ₽</span></div></div>';
const detail=(withState=true,available=true)=>doc(
  '<link rel="canonical" href="'+origin+'/"><script type="application/ld+json">'+JSON.stringify({'@graph':[{'@type':'Product',name:'Молоко пример',brand:{name:'Example'},description:'Пример описания',offers:{url:product,price:105,priceCurrency:'RUB',availability:available?'InStock':'OutOfStock'}}]})+'</script>'+
  (withState?state([{...data,available}]):'')+
  '<main data-testid="good-page-desktop"><div data-testid="product-card-header"><h1 data-testid="product-title">Молоко пример</h1><div data-testid="product-amount">930 мл</div></div><div data-testid="product-info"><section data-testid="add-to-cart-bar">'+(available?'<span data-testid="price-text">105 ₽</span><span data-testid="price-old-text">109 ₽</span>':'<button data-testid="snippet-control">Раскупили</button>')+'</section><div data-testid="description-item-ingredientsLoc"><div><h3>Полный состав</h3><span>Молоко нормализованное.</span></div></div><dl data-testid="traits-list-perPortion"><dt>белки</dt><dd>27,9</dd></dl></div><div data-testid="product-upsale">'+card('/good/recommended','other')+'</div></main>');
const session=(mode:'manual'|'auto'='auto'):UaeSession=>({id:'example-session',market:'lavka',mode,active:true,paused:false,startedAt:'2026-01-01T00:00:00Z',stoppedAt:null,sourceTabId:1,sourceUrl:origin+'/search',products:[],tasks:[],generation:0,nextRequestAt:0,consecutiveFailures:0,lastError:null});

describe('Yandex Lavka',()=>{
  it('recognizes product, root, category and search routes without broad host matching',()=>{
    expect(detectMarketplace(listing)).toBe('lavka');
    for(const url of [origin+'/',origin+'/catalog/grocery/category/sample',listing])expect(uaeListingMarket(url)).toBe('lavka');
    expect(uaeProductKey(product+'/?tracking=fixture','lavka')).toBe(product);
    expect(uaeListingMarket(product)).toBeNull();
    expect(uaeProductKey('https://lavka.yandex.ru.example.test/good/example-milk','lavka')).toBeNull();
    expect(uaeProductKey(origin+'/cart','lavka')).toBeNull();
  });
  it('reads only rendered result cards and deduplicates clean URLs, not cart or recommendations',()=>{
    const page=doc(state([data,{...data,id:'hidden',deepLink:'hidden-product'}])+'<main>'+card('/good/example-milk?tracking=fixture')+card('/good/example-milk')+'<div data-testid="product-upsale">'+card('/good/recommended','other')+'</div>'+card('https://example.test/good/wrong','wrong')+'</main><aside data-testid="cart_item_example">'+card('/good/cart-only','cart')+'</aside>');
    const result=readUaePage(page,listing)!;
    expect(result.products).toHaveLength(1);
    expect(result.products[0]).toMatchObject({name:'Молоко пример',sku:'example-1',url:product,price:105,originalPrice:109,availability:'InStock',source:'listing',currency:'RUB',specifications:{'Количество / вес':'930 мл'}});
    expect(JSON.stringify(result)).not.toContain('private-');
    expect(scanUaeListing(page,listing,new Set([product]))).toEqual([]);
    expect(scanFastListing(page,listing,'pass')).toHaveLength(1);
    expect(quickCommerceSnapshot(page,listing,'listing',true)).toMatchObject({count:1,text:'Молоко пример — 105 ₽'});
  });
  it('reads only the requested detail and preserves observed amount, full ingredients and both nutrition bases',()=>{
    const result=readUaePage(detail(),product)!;
    expect(result.pageType).toBe('product');expect(result.products).toHaveLength(1);
    expect(result.products[0]).toMatchObject({sku:'example-1',price:105,originalPrice:109,composition:'Молоко нормализованное.',brand:'Example',specifications:{'Количество / вес':'930 мл','На 100 г · белки':'3','Вся порция · белки':'27,9','Производитель, страна':'Example, Россия'}});
    expect(JSON.stringify(result)).not.toContain('private-');
    expect(JSON.stringify(result)).not.toContain('Not the full ingredients');
    expect(readUaePage(detail(),origin+'/good/different')?.products).toEqual([]);
  });
  it('uses the exact offer URL instead of an unrelated canonical root and leaves an unknown SKU empty',()=>{
    const result=readUaePage(detail(false),product)!;
    expect(result.products[0]).toMatchObject({sku:null,url:product,source:'product',price:105,composition:'Молоко нормализованное.'});
  });
  it('keeps an unavailable card instead of borrowing the recommendation price',()=>{
    expect(readUaePage(detail(true,false),product)?.products[0]).toMatchObject({availability:'OutOfStock',price:105});
  });
  it('rejects category AggregateOffer and cart-only root as products',()=>{
    const page=doc('<script type="application/ld+json">{"@type":"Product","offers":{"@type":"AggregateOffer","lowPrice":1,"highPrice":100}}</script><main></main><aside>'+card('/good/cart-only','cart')+'</aside>');
    expect(readUaePage(page,origin+'/')?.products).toEqual([]);
  });
  it('manual visits deduplicate and never enqueue catalog requests, including pause and mismatched identity',()=>{
    const p=readUaePage(detail(),product)!.products[0]!,s=session('manual');
    const first=recordUaeVisit(s,p);expect(first.tasks).toHaveLength(1);expect(first.tasks[0]?.state).toBe('done');
    expect(recordUaeVisit(first,p).products).toHaveLength(1);
    expect(recordUaeVisit(first,{...p,sku:'other'})).toBe(first);
    expect(recordUaeVisit({...first,paused:true},p).tasks).toEqual(first.tasks);
    expect(mergeUaeCandidates(first,[{...p,source:'listing'}],origin+'/search').accepted).toEqual([]);
  });
  it('auto-enrichment rejects conflicting SKU and does not substitute stale listing price or availability',()=>{
    const p=readUaePage(detail(),product)!.products[0]!,queued=mergeUaeCandidates(session(),[{...p,source:'listing',price:25}],origin+'/search').session;
    expect(completeUaeTask(queued,product,{...p,sku:'different'})).toBe(queued);
    const complete=completeUaeTask(queued,product,{...p,price:null,availability:'OutOfStock'});
    expect(complete.tasks[0]?.state).toBe('done');expect(complete.products[0]).toMatchObject({price:null,availability:'OutOfStock'});
  });
});

