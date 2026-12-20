import {detectMarketplace,type MarketId} from './marketplaces';
import {marketplacePageKind} from './marketplace-page-kind';
import {scanFastListing,fastListingMarket} from './fast-listing';
import {parseOzonProduct} from './ozon';
import {parseAliProduct} from './aliexpress';
import {parseWbProduct} from './wildberries';
import {readUaePage} from './uae-marketplaces';

export type QuickCommerceKind='product'|'listing';
export interface QuickCommerceResult{market:MarketId;kind:QuickCommerceKind;count:number;text:string}
interface ProductSummary{
  title?:string|null;name?:string|null;url:string;price?:number|null;currency?:string|null;
  listingPrice?:number|null;listingPriceLabel?:string|null;listingPriceBasis?:'minimum'|'displayed'|null;
  displayedPrice?:number|null;displayedPriceLabel?:string|null;displayedPriceBasis?:string|null;
  priceBasis?:string;cardPrice?:number|null;cardPriceLabel?:string|null;walletPrice?:number|null;couponPrice?:number|null;
}
const clean=(value:string|null|undefined)=>value?.replace(/\s+/g,' ').trim().slice(0,500)||'';
const finite=(value:number|null|undefined):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
function priceText(p:ProductSummary,ru:boolean):string{
  const price=p.listingPrice??p.displayedPrice??p.price;
  const label=clean(p.listingPriceLabel??p.displayedPriceLabel);
  // The amount label alone may omit the condition shown elsewhere on the card.
  const number=(n:number)=>new Intl.NumberFormat(ru?'ru-RU':'en-US',{maximumFractionDigits:2}).format(n);
  const currency=p.currency==='RUB'?'₽':p.currency;
  const amount=(n:number)=>number(n)+(currency?' '+currency:'');
  if(finite(price)){
    const minimum=p.listingPriceBasis==='minimum'||p.displayedPriceBasis==='minimum'||p.priceBasis==='range_minimum';
    let value=label||amount(price);
    if(minimum&&!/^(?:от|from)\s/i.test(value))value=(ru?'от ':'from ')+value;
    if(p.displayedPriceBasis==='ya_pay'&&!/Яндекс\s*Пэй|Yandex Pay/i.test(value))value+=ru?' (с Яндекс Пэй)':' (with Yandex Pay)';
    if(p.displayedPriceBasis==='selected_option'&&!/выбранн|selected option/i.test(value))value+=ru?' (выбранный вариант)':' (selected option)';
    return value;
  }
  if(finite(p.cardPrice)){
    const value=clean(p.cardPriceLabel)||amount(p.cardPrice);
    return /с картой|with card/i.test(value)?value:value+(ru?' (с картой)':' (with card)');
  }
  if(finite(p.walletPrice))return amount(p.walletPrice)+(ru?' (WB Кошелёк)':' (WB Wallet)');
  if(finite(p.couponPrice))return amount(p.couponPrice)+(ru?' (с купоном)':' (with coupon)');
  return ru?'цена не указана':'price unavailable';
}
export function quickCommerceText(products:readonly ProductSummary[],kind:QuickCommerceKind,ru:boolean){
  return products.map(p=>{
    const title=clean(p.title??p.name)||(ru?'Название не указано':'Name unavailable');
    return title+' — '+priceText(p,ru)+(kind==='product'?'\n'+p.url:'');
  }).join('\n');
}
/** Only the currently loaded DOM, with the established provider-specific scope.
 * No recording reads/writes, network requests, scrolling or detail expansion. */
export function quickCommerceSnapshot(doc:Document,url:string,kind:QuickCommerceKind,ru:boolean):QuickCommerceResult|null{
  const market=detectMarketplace(url);if(!market)return null;
  let products:ProductSummary[];
  if(kind==='listing'){
    if(fastListingMarket(url)!==market)return null;
    products=scanFastListing(doc,url,crypto.randomUUID()).map(row=>row.product);
  }else{
    if(marketplacePageKind(market,url)!=='product')return null;
    const u=new URL(url);
    const p=market==='ozon'?parseOzonProduct(doc,u):market==='ali'?parseAliProduct(doc,u):market==='wb'?parseWbProduct(doc,u):readUaePage(doc,u)?.products.find(p=>p.source==='product');
    products=p?[p]:[];
  }
  return {market,kind,count:products.length,text:quickCommerceText(products,kind,ru)};
}
