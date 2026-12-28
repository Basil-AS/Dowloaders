/** Shared provider route metadata. Importing it never loads a parser. */
import {LAVKA_CARD_PATH,LAVKA_LISTING_PATH} from './yandex-lavka';
export const GGSEL_PRODUCT_PATH=/^\/catalog\/product\/[^/]+-\d{3,15}\/?$/;
export const GGSEL_LISTING_PATH=/^\/catalog\/(?!product(?:\/|$))[^/]+(?:\/[^/]+)*\/?$/;
export const PLATI_PRODUCT_PATH=/^\/itm\/(?:[^/]+\/)?\d{3,15}\/?$/;
export const PLATI_LISTING_PATH=/^\/games\/[^/]+\/\d{1,15}\/?$/;
export const YANDEX_CARD_PATH=/^\/(?:card\/[^/]+|product--[^/]+|product)\/\d{3,24}\/?$/;
export const YANDEX_LISTING_PATH=/^\/(?:search\/?|category\/[^/]+(?:\/[^/]+)*\/?|catalog--[^/]+\/\d+(?:\/list)?\/?|catalog\/\d+(?:\/list)?\/?|brands--[^/]+\/\d+(?:\/list)?\/?|business--[^/]+\/\d+(?:\/list)?\/?|shop--[^/]+\/\d+(?:\/list)?\/?|special\/[^/]+(?:\/[^/]+)*\/?|promo\/[^/]+(?:\/[^/]+)*\/?)$/;
export const UAE_MARKETS={
  lavka:{label:'Яндекс Лавка',hosts:['lavka.yandex.ru'],cards:['main [data-testid="product-card"]'],url:LAVKA_CARD_PATH,productPath:LAVKA_CARD_PATH,listingPath:LAVKA_LISTING_PATH,currency:'RUB'},
  ggsel:{label:'GGsel',hosts:['ggsel.net'],cards:['[data-testid="product-content"] [class*="_productList"] [data-testid="card"]'],url:GGSEL_PRODUCT_PATH,productPath:GGSEL_PRODUCT_PATH,listingPath:GGSEL_LISTING_PATH,currency:'RUB'},
  plati:{label:'Plati.market',hosts:['plati.market'],cards:['main #item_list > li.section-list__item > a.card[href]'],url:PLATI_PRODUCT_PATH,productPath:PLATI_PRODUCT_PATH,listingPath:PLATI_LISTING_PATH,currency:'RUB'},
  yandexmarket:{label:'Яндекс Маркет',hosts:['market.yandex.ru'],cards:['[data-auto="searchOrganic"] [data-zone-name="productSnippet"]','[data-auto="searchOrganic"]','article[data-autotest-id="product-snippet"]','[data-zone-name="productSnippet"]'],url:YANDEX_CARD_PATH,productPath:YANDEX_CARD_PATH,listingPath:YANDEX_LISTING_PATH,currency:'RUB'},
  jumbo:{label:'Jumbo UAE',hosts:['www.jumbo.ae','jumbo.ae'],cards:['[data-product-id]','.product-item','[class*="product-item"]'],url:/\/(?:[^/]*laptop|personal-computers|product)\b/i,productPath:/\/(?:p|product)\//i,listingPath:/personal-computers|laptops?|computers?/i},
  carrefour:{label:'Carrefour UAE',hosts:['www.carrefouruae.com','carrefouruae.com'],cards:['[data-testid*="product"]','[class*="product-card"]'],url:/\/(?:c\/|p\/|product)/i,productPath:/\/(?:p|product)\//i,listingPath:/\/c\/|\/search|laptops?/i},
  virgin:{label:'Virgin Megastore UAE',hosts:['www.virginmegastore.ae','virginmegastore.ae'],cards:['[data-product-id]','.product-item','[class*="product-item"]'],url:/\/(?:c\/|p\/|product)/i,productPath:/\/(?:p|product)\//i,listingPath:/\/c\/|\/category\/|\/search|laptops?/i},
  sharafdg:{label:'Sharaf DG UAE',hosts:['uae.sharafdg.com','sharafdg.com'],cards:['[data-product-id]','.product-item','[class*="product-card"]','.product-wrapper'],url:/\/(?:product|p|catalog)/i,productPath:/\/(?:product|p)\//i,listingPath:/\/c\/|\/category\/|\/search|laptops?/i},
  emax:{label:'Emax UAE',hosts:['uae.emaxme.com','emaxme.com'],cards:['[data-product-id]','.product-item','[class*="product-card"]'],url:/\/(?:product|p\/|shop-)|\/buy-.*-p-[a-z0-9]+/i,productPath:/\/(?:product|p\/)|\/buy-.*-p-[a-z0-9]+/i,listingPath:/\/shop-.*laptop|\/category\/|\/search|laptops?/i},
  noon:{label:'noon UAE',hosts:['www.noon.com','noon.com'],cards:['[data-qa="product-card"]','[data-testid*="product"]','[class*="ProductBox"]'],url:/\/(?:p\/|product)/i,productPath:/\/(?:p|product)\//i,listingPath:/\/electronics-and-mobiles\/|\/search|laptops?/i},
  amazon:{label:'Amazon.ae',hosts:['www.amazon.ae','amazon.ae'],cards:['[data-component-type="s-search-result"][data-asin]'],url:/\/(?:dp|gp\/product|gp\/aw\/d)\/[a-z0-9]{10}(?:\/|$)/i,productPath:/\/(?:dp|gp\/product|gp\/aw\/d)\/[a-z0-9]{10}(?:\/|$)/i,listingPath:/^\/(?:s|b)(?:\/|$)/i},
  ulybka:{label:'Улыбка Радуги',hosts:['www.r-ulybka.ru','r-ulybka.ru'],cards:['main [id^="product_card_"]'],url:/\/catalog\/(?:[^/]+\/)*goods\/[^/]+\/[^/]+(?:\/|$)/i,productPath:/\/catalog\/(?:[^/]+\/)*goods\/[^/]+\/[^/]+(?:\/|$)/i,listingPath:/\/catalog\/|\/search\//i,currency:'RUB'},
  perekrestok:{label:'Перекрёсток',hosts:['www.perekrestok.ru','perekrestok.ru'],cards:['main .product-card','main [data-qa^="product-card-"]'],url:/\/product\/[^/]+--\d+(?:\/|$)/i,productPath:/\/product\/[^/]+--\d+(?:\/|$)/i,listingPath:/^\/$|\/catalog(?:\/|$)|\/cat(?:\/|$)|\/tags?\/|\/search(?:\/|$)/i,currency:'RUB'},
  vkusvill:{label:'ВкусВилл',hosts:['vkusvill.ru','www.vkusvill.ru'],cards:['main .ProductCards__list .ProductCard.js-datalayer-catalog-list-item'],url:/\/goods\/[^/]+-\d+\/$/i,productPath:/\/goods\/[^/]+-\d+\/$/i,listingPath:/\/goods(?:\/|$)|\/search\//i,currency:'RUB'},
  dns:{label:'DNS',hosts:['www.dns-shop.ru','dns-shop.ru'],cards:['.catalog-products[data-catalog-products] .catalog-product[data-id="product"]'],url:/^\/product\/[a-f0-9]{16,24}\/[^/]+\/?$/i,productPath:/^\/product\/[a-f0-9]{16,24}\/[^/]+\/?$/i,listingPath:/^\/(?:catalog(?:\/|$)|search\/?$)/i,currency:'RUB'},
  citilink:{label:'Ситилинк',hosts:['www.citilink.ru','citilink.ru'],cards:['[data-meta-name="ProductListLayout"] [data-meta-name="SnippetProductVerticalLayout"]'],url:/^\/product\/[^/]+-[a-z0-9]{6,12}\/?$/i,productPath:/^\/product\/[^/]+-[a-z0-9]{6,12}\/?$/i,listingPath:/^\/(?:catalog(?:\/|$)|search(?:\/|$))/i,currency:'RUB'},
} as const;
export type UaeMarketId=keyof typeof UAE_MARKETS;
const marketByHost=new Map<string,UaeMarketId>();
for(const id of Object.keys(UAE_MARKETS) as UaeMarketId[])for(const host of UAE_MARKETS[id].hosts){
  if(marketByHost.has(host))throw Error('DUPLICATE_RETAIL_HOST');
  marketByHost.set(host,id);
}
function marketFromUrl(value:string|URL):UaeMarketId|null{
  try{const u=new URL(String(value));if(u.protocol!=='https:'||u.username||u.password||u.port)return null;return marketByHost.get(u.hostname)??null;}catch{return null;}
}
export function uaeMarketFromUrl(value:string|URL):UaeMarketId|null{return marketFromUrl(value);}
export function uaeProductKey(value:string|URL,market?:UaeMarketId):string|null{
  try{const u=new URL(String(value)),id=market??marketFromUrl(u);if(!id||marketFromUrl(u)!==id||!UAE_MARKETS[id].productPath.test(u.pathname))return null;u.search='';u.hash='';
    if(id==='lavka')u.pathname=u.pathname.replace(/\/$/,'');
    if(id==='amazon'){const asin=u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/i)?.[1];if(asin)u.pathname=`/dp/${asin.toUpperCase()}/`;}
    return u.href;
  }catch{return null;}
}
export function uaeCardIdentity(value:string|URL,market?:UaeMarketId):string|null{
  const key=uaeProductKey(value,market);if(!key)return null;
  const u=new URL(key),id=market??marketFromUrl(u),path=u.pathname.replace(/\/$/,'');
  const native=id==='yandexmarket'||id==='ggsel'||id==='plati'||id==='perekrestok'||id==='vkusvill'?path.match(/[-/](\d+)$/)?.[1]:id==='amazon'?path.match(/\/dp\/([A-Z0-9]{10})$/)?.[1]:id==='ulybka'?path.match(/\/goods\/[^/]+\/(\d+)$/)?.[1]:undefined;
  return native?id+':'+native:id+':'+path;
}
export function uaeListingMarket(value:string|URL):UaeMarketId|null{
  try{const u=new URL(String(value)),id=marketFromUrl(u);return id&&!UAE_MARKETS[id].productPath.test(u.pathname)&&UAE_MARKETS[id].listingPath.test(u.pathname)?id:null;}catch{return null;}
}
