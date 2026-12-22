import type {UaeProduct,RetailPriceObservation} from './uae-marketplaces';

export type DigitalMarket='ggsel'|'plati';
import {GGSEL_PRODUCT_PATH,GGSEL_LISTING_PATH,PLATI_PRODUCT_PATH,PLATI_LISTING_PATH} from './retail-routes';
export {GGSEL_PRODUCT_PATH,GGSEL_LISTING_PATH,PLATI_PRODUCT_PATH,PLATI_LISTING_PATH} from './retail-routes';
const hosts:Record<DigitalMarket,string>={ggsel:'ggsel.net',plati:'plati.market'};
const productPaths={ggsel:GGSEL_PRODUCT_PATH,plati:PLATI_PRODUCT_PATH};
const clean=(value:unknown,max=12000):string|null=>typeof value==='string'&&value.trim()?value.replace(/[\u200b\u200e\u200f]/g,'').replace(/\s+/g,' ').trim().slice(0,max):null;
const text=(root:ParentNode|null|undefined,selector:string,max=500)=>clean(root?.querySelector(selector)?.textContent,max);
function safeUrl(raw:unknown,base:URL,market:DigitalMarket):URL|null{
  if(typeof raw!=='string'||!raw)return null;
  try{const u=new URL(raw,base);if(u.protocol!=='https:'||u.hostname!==hosts[market]||u.username||u.password||u.port)return null;u.search='';u.hash='';return u;}catch{return null;}
}
export function digitalProductId(value:string|URL,market:DigitalMarket):string|null{
  try{const u=new URL(String(value));return safeUrl(u.href,u,market)&&productPaths[market].test(u.pathname)?u.pathname.match(/[-/](\d{3,15})\/?$/)?.[1]??null:null;}catch{return null;}
}
function image(raw:unknown,market:DigitalMarket):string|null{
  if(typeof raw!=='string'||!raw)return null;
  try{
    // Do not turn locally saved asset paths into purported CDN URLs.
    const u=new URL(raw.startsWith('//')?'https:'+raw:raw);
    if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
    if(market==='ggsel'&&!['img.ggsel.net','static.ggsel.com'].includes(u.hostname))return null;
    if(market==='plati'&&!['digiseller2.mycdn.ink','digiseller.mycdn.ink'].includes(u.hostname))return null;
    const allowed=new URLSearchParams();
    if(market==='plati')for(const [k,v] of u.searchParams)if(/^(?:idp|idc|id|w|h)$/i.test(k)&&/^\d{1,15}$/.test(v))allowed.set(k,v);
    u.search=allowed.toString();u.hash='';return u.href;
  }catch{return null;}
}
function money(raw:string|null):{amount:number;currency:string;minimum:boolean}|null{
  const match=raw?.match(/^(?:(от|from)\s+)?(\d[\d\s]*(?:[.,]\d{1,2})?)\s*(₽|RUB|USD|EUR|\$|€)$/i);
  if(!match)return null;
  const amount=Number(match[2]!.replace(/\s/g,'').replace(',','.')),symbol=match[3]!.toUpperCase();
  return Number.isFinite(amount)&&amount>=0?{amount,currency:symbol==='₽'?'RUB':symbol==='$'?'USD':symbol==='€'?'EUR':symbol,minimum:!!match[1]}:null;
}
function exactCount(raw:string|null):number|null{
  // Approximate/rounded counts remain labels, not exact counts.
  if(!raw||/[+]|тыс|млн|[kmкм]\b/i.test(raw))return null;
  const m=raw.match(/^(?:Продано\s+|Отзывы\s+)?(\d[\d\s]*)(?:\s+(?:продаж[аи]?|отзыв(?:ов|а)?|оцен(?:ок|ки|ка)))?$/i);
  const n=m?Number(m[1]!.replace(/\s/g,'')):NaN;return Number.isSafeInteger(n)&&n>=0?n:null;
}
function score(raw:string|null):number|null{
  if(!raw||!/^[0-5](?:[.,]\d{1,2})?$/.test(raw))return null;
  const n=Number(raw.replace(',','.'));return n<=5?n:null;
}
function blank(sku:string,name:string,url:string,source:'listing'|'product',now:string):UaeProduct{
  return {sku,name,url,price:null,currency:null,originalPrice:null,availability:null,brand:null,description:null,image:null,images:[],composition:null,rating:null,reviewCount:null,specifications:{},source,observedAt:now,parserVersion:'digital/1'};
}
function setPrice(p:UaeProduct,label:string|null,source:'listing'|'product',now:string,selected=false){
  p.displayedPriceLabel=label;
  const v=money(label);if(!v)return;
  p.displayedPrice=v.amount;p.currency=v.currency;p.displayedPriceBasis=v.minimum?'minimum':selected?'selected_option':'unknown';
  const observation:RetailPriceObservation={kind:'displayed',amount:v.amount,currency:v.currency,source,evidence:selected?'dom:selected-option-price':'dom:displayed-price',observedAt:now};
  p.priceObservations=[observation];
}
function seller(p:UaeProduct,anchor:Element|null|undefined,base:URL,market:DigitalMarket){
  const url=safeUrl(anchor?.getAttribute('href'),base,market);
  const id=market==='ggsel'?url?.pathname.match(/^\/sellers\/(\d+)\/?$/)?.[1]:url?.pathname.match(/^\/seller\/[^/]+\/(\d+)\/?$/)?.[1];
  if(id&&url){p.sellerId=id;p.sellerUrl=url.href;p.sellerName=clean(anchor?.textContent,200);}
}
function images(p:UaeProduct,nodes:Iterable<Element>,market:DigitalMarket){
  const urls=[...new Set(Array.from(nodes).flatMap(el=>{
    const v=image(el.getAttribute('src'),market)??image(el.getAttribute('data-src'),market);return v?[v]:[];
  }))].slice(0,60);
  p.images=urls;p.image=urls[0]??null;
}
function description(el:Element|null|undefined):string|null{
  if(!el)return null;
  const clone=el.cloneNode(true) as Element;
  clone.querySelectorAll('script,style,form,input,textarea,button,iframe,template,noscript').forEach(x=>x.remove());
  return clean(clone.textContent,12000);
}
export function digitalListingProducts(doc:Document,base:URL,market:DigitalMarket,now=new Date().toISOString()):UaeProduct[]{
  const out=new Map<string,UaeProduct>();
  const selector=market==='ggsel'?'[data-testid="product-content"] [class*="_productList"] [data-testid="card"]':'main #item_list > li.section-list__item > a.card[href]';
  for(const card of doc.querySelectorAll(selector)){
    if(card.closest('[data-testid="product-page"],[data-testid="bottom-goods-cards"],[class*="recommend" i],.swiper,.suggestion,aside'))continue;
    const a=market==='ggsel'?card.querySelector('[data-testid="card-link"][href]'):card;
    const u=safeUrl(a?.getAttribute('href'),base,market),sku=u?digitalProductId(u,market):null;
    if(!u||!sku||out.has(sku))continue;
    const content=market==='ggsel'?card.querySelector('[data-testid="card-content"]'):card;
    const name=market==='ggsel'?(text(content,'[class*="_description"]')??clean(card.querySelector('[data-testid="card-image"]')?.getAttribute('alt'),500)):
      text(content,'span.footnote-medium.text-break');
    if(!name)continue;
    const p=blank(sku,name,u.href,'listing',now);
    setPrice(p,market==='ggsel'?text(content,'[class$="_price"]',80):text(content,'.title-bold.color-text-title',80),'listing',now);
    p.purchasesLabel=market==='ggsel'?text(content,'[data-testid="card-counter"]',100):text(content,'.footnote-regular.color-text-tertiary',100);
    p.purchasesCount=exactCount(p.purchasesLabel??null);
    if(market==='plati')p.sellerName=text(card,'.card-image-wrapper .caption-semibold.color-text-secondary',200);
    if(market==='ggsel')p.specifications=Object.fromEntries([['Категория',text(content,'[data-testid="product-header-category"]')]].filter((entry):entry is [string,string]=>!!entry[1]));
    images(p,card.querySelectorAll(market==='ggsel'?'[data-testid="card-image"]':'img.preview-image'),market);
    out.set(sku,p);
  }
  return [...out.values()];
}
function readSpecs(root:Element,selectors:string[]):Record<string,string>{
  const specs:Record<string,string>={};
  for(const sel of selectors){
    for(const block of root.querySelectorAll(sel)){
      if(block.closest('form,[class*="recommend" i],.swiper,.suggestion,aside'))continue;
      const dts=block.querySelectorAll('dt');
      if(dts.length){
        for(const dt of dts){
          const k=clean(dt.textContent,120)?.replace(/:$/,''),v=clean(dt.nextElementSibling?.textContent,300);
          if(k&&v&&Object.keys(specs).length<60)specs[k]=v;
        }
        continue;
      }
      for(const row of block.querySelectorAll('tr,li,[data-testid="characteristic-item"],[class*="spec" i],[class*="param" i]')){
        if(row.querySelector('input,textarea,select,button'))continue;
        const cells=row.children.length>=2?[row.children[0],row.children[1]]:null;
        const k=clean(cells?.[0]?.textContent,120)?.replace(/:$/,'');
        const v=clean(cells?.[1]?.textContent,300);
        if(k&&v&&k!==v&&Object.keys(specs).length<60)specs[k]=v;
      }
    }
  }
  return specs;
}
export function digitalProductPage(doc:Document,base:URL,market:DigitalMarket,now=new Date().toISOString()):UaeProduct|null{
  const sku=digitalProductId(base,market);if(!sku)return null;
  const canonical=safeUrl(doc.querySelector('link[rel="canonical"]')?.getAttribute('href'),base,market);
  if(!canonical||digitalProductId(canonical,market)!==sku)return null;
  // Product overlays may retain a complete catalog behind the active card.
  // Never read a generic h1, a recommended card, or an account form.
  const root=market==='ggsel'?doc.querySelector('[data-testid="product-page"]'):doc.getElementById('item'+sku);
  if(!root)return null;
  const name=market==='ggsel'?text(root,'[data-testid="product-header-title"]'):text(root,'section.product-details h1');
  if(!name)return null;
  const p=blank(sku,name,base.origin+base.pathname,'product',now);
  if(market==='ggsel'){
    const form=root.querySelector('[data-testid="product-form"]');
    p.optionGroups=Array.from(form?.querySelectorAll('[data-testid="product-form-toggle"]')??[]).map(group=>({
      name:text(group.parentElement,'[data-testid="product-form-radio-label"]',150),
      options:Array.from(group.querySelectorAll('[data-testid="toggle-group-toggle"]')).flatMap(el=>{
        const label=clean(el.textContent,300);return label?[{label,selected:el.getAttribute('aria-pressed')==='true'}]:[];
      }).slice(0,100)
    })).filter(group=>group.options.length>0).slice(0,20);
    setPrice(p,text(root,'[data-testid="product-price"]',80),'product',now,p.optionGroups.some(g=>g.options.some(o=>o.selected)));
    const oldVal=money(text(root,'[data-testid="product-old-price"]',80));
    if(oldVal&&p.currency===oldVal.currency&&p.displayedPrice!=null&&oldVal.amount>p.displayedPrice)p.originalPrice=oldVal.amount;
    p.rating=score(text(root,'[data-testid="product-stats-rating"]',30));
    p.purchasesLabel=text(root,'[data-testid="product-stats-sell-count"]',100);
    p.reviewCountLabel=text(root,'[data-testid="product-stats-button"]',100);
    p.description=description(root.querySelector('[data-testid="product-info-section"] [data-testid="seo-text"]'));
    const specs=readSpecs(root,['[data-testid="product-characteristics"]','[data-testid="product-info-section"] dl']);
    const category=text(root,'[data-testid="product-header-category"]',150);
    if(category&&!specs['Категория'])specs['Категория']=category;
    p.specifications=specs;
    seller(p,root.querySelector('[data-testid="seller-stats"] [data-testid="seller-name"]'),base,market);
    if(p.sellerId){
      p.sellerRating=score(text(root,'[data-testid="seller-stats"] [data-testid="rating"]',30));
      p.sellerRatingCountLabel=text(root,'[data-testid="seller-stats"] [data-testid="rating-counter"]',100);
      p.sellerOrdersLabel=text(root,'[data-testid="seller-sells"]',100);
    }
    images(p,root.querySelectorAll('[data-testid="product-image"]'),market);
  }else{
    const form=root.querySelector('#PriceForm');
    // Read only labels of public option controls; never input values,
    // free-text fields, hidden fields, purchase/account identifiers or tokens.
    const groups=new Map<string,{name:string|null;options:{label:string;selected:boolean}[]}>();
    for(const input of Array.from(form?.querySelectorAll<HTMLInputElement>('input[type="radio"],input[type="checkbox"]')??[]).slice(0,200)){
      const label=Array.from(form!.querySelectorAll('label[for]')).find(el=>el.getAttribute('for')===input.id);
      const value=clean(label?.textContent,300);if(!value)continue;
      const key=input.name||input.type;
      const group=groups.get(key)??{name:null,options:[]};group.options.push({label:value,selected:input.checked||input.hasAttribute('checked')});groups.set(key,group);
    }
    p.optionGroups=[...groups.values()].slice(0,20);
    const prices=[...new Set(Array.from(root.querySelectorAll('#product_price1,#product_price2')).map(el=>clean(el.textContent,80)).filter((v):v is string=>!!v))];
    if(prices.length===1)setPrice(p,prices[0]!, 'product',now,p.optionGroups.some(g=>g.options.some(o=>o.selected)));
    const oldVal=money(text(root,'.old-price,.product-price__old',80));
    if(oldVal&&p.currency===oldVal.currency&&p.displayedPrice!=null&&oldVal.amount>p.displayedPrice)p.originalPrice=oldVal.amount;
    p.description=description(root.querySelector('#description-tab-content .product-details'));
    p.specifications=readSpecs(root,['#characteristics-tab-content','section.product-details dl','.product-specs']);
    seller(p,root.querySelector('#seller_info_btn1,#seller_info_btn2'),base,market);
    const primary=root.querySelector('section.product-details');
    p.purchasesLabel=Array.from(primary?.querySelectorAll('span.footnote-regular')??[]).map(el=>clean(el.textContent,100)).find(v=>v&&/^Продано\s/i.test(v))??null;
    p.reviewCountLabel=text(primary,'.id_reviews_link',100);
    images(p,root.querySelectorAll('#preview-slider img.preview-image'),market);
  }
  p.purchasesCount=exactCount(p.purchasesLabel??null);
  p.reviewCount=exactCount(p.reviewCountLabel??null);
  p.detailsStatus='unconfirmed';
  return p;
}
