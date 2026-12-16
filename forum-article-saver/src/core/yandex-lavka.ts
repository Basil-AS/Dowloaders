import type {UaeProduct,RetailPriceObservation} from './uae-marketplaces';

/** Only the Russian public storefront; never retain session or address parameters. */
export const LAVKA_CARD_PATH=/^\/good\/[a-z0-9][a-z0-9_-]*\/?$/i;
export const LAVKA_LISTING_PATH=/^\/(?:$|search\/?$|catalog(?:\/|$))/i;
const HOST='lavka.yandex.ru',VERSION='lavka/1',MAX_STATE=5*1024*1024;
type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj=>x&&typeof x==='object'&&!Array.isArray(x)?x as Obj:{};
const arr=(x:unknown):unknown[]=>Array.isArray(x)?x:[];
const clean=(x:unknown,max=12000):string|null=>{
  if(typeof x!=='string')return null;
  const v=x.replace(/<\/?notr>/gi,'').replace(/[\u00ad\u200b\u2060]/g,'').replace(/\s+/g,' ').trim();
  return v&&!/[<>]/.test(v)?v.slice(0,max):null;
};
const txt=(root:ParentNode,selector:string,max=12000)=>clean(root.querySelector(selector)?.textContent,max);
const number=(x:unknown):number|null=>{
  if(typeof x==='number')return Number.isFinite(x)&&x>=0?x:null;
  if(typeof x!=='string')return null;
  const v=x.replace(/\s/g,'').replace(',','.');
  if(!/^\d+(?:\.\d{1,2})?$/.test(v))return null;
  const n=Number(v);return Number.isFinite(n)?n:null;
};
const money=(x:unknown):number|null=>typeof x==='string'&&/₽\s*$/.test(x)?number(x.replace(/₽\s*$/,'')):null;
const sku=(x:unknown)=>typeof x==='string'&&/^[a-z0-9_-]{1,120}$/i.test(x)?x:null;
export function lavkaProductUrl(value:unknown,base:URL):string|null{
  if(typeof value!=='string')return null;
  try{const u=new URL(value,base);if(u.protocol!=='https:'||u.hostname!==HOST||u.username||u.password||u.port||!LAVKA_CARD_PATH.test(u.pathname))return null;
    return u.origin+u.pathname.replace(/\/$/,'');
  }catch{return null;}
}
function image(value:unknown,base:URL):string|null{
  if(typeof value!=='string')return null;
  try{const u=new URL(value.replace('{w}','500').replace('{h}','500'),base);
    if(u.protocol!=='https:'||u.hostname!=='avatars.mds.yandex.net'||u.username||u.password||u.port||!u.pathname.startsWith('/get-grocery-goods/'))return null;
    return u.origin+u.pathname;
  }catch{return null;}
}
/** The page also contains account, cart and address state. Never traverse
 * it recursively or export it. Read only the explicit regular product array,
 * then select a product by URL and, where available, the rendered identity. */
function products(doc:Document):Obj[]{
  const raw=doc.getElementById('storedehydratedstate-data')?.textContent;
  if(!raw||raw.length>MAX_STATE)return [];
  try{return arr(obj(obj(JSON.parse(raw)).products).regular).map(obj).filter(x=>x.type==='good'&&!!sku(x.id));}catch{return [];}
}
function stateUrl(x:Obj,base:URL){return typeof x.deepLink==='string'?lavkaProductUrl('/good/'+x.deepLink,base):null;}
function stateFor(rows:Obj[],url:string,base:URL,id?:string|null):Obj{
  const found=rows.filter(p=>stateUrl(p,base)===url&&(!id||p.id===id));return found.length===1?found[0]!:{};
}
function ldProduct(doc:Document,url:string,base:URL):Obj{
  for(const s of doc.querySelectorAll('script[type="application/ld+json"]')){
    const raw=s.textContent;if(!raw||raw.length>MAX_STATE)continue;
    try{const value:unknown=JSON.parse(raw);const nodes=Array.isArray(value)?value:[value,...arr(obj(value)['@graph'])];
      for(const node of nodes){const p=obj(node),offer=obj(p.offers);
        if(p['@type']==='Product'&&lavkaProductUrl(offer.url??p.url,base)===url)return p;
      }
    }catch{/* malformed unrelated SEO metadata */}
  }return {};
}
function stateName(p:Obj){return clean(p.longTitle,300)??clean(p.title,300);}
function statePrice(p:Obj,key:'currentPrice'|'oldPrice'){
  const observed=money(p[key+'Signed']),n=number(p[key]);return observed!==null&&observed===n?n:null;
}
function baseRow(url:string,name:string,source:'listing'|'product',id:string|null,at:string):UaeProduct{
  return {sku:id,name,url,price:null,currency:'RUB',originalPrice:null,availability:null,brand:null,description:null,composition:null,image:null,images:[],rating:null,reviewCount:null,specifications:{},source,observedAt:at,parserVersion:VERSION};
}
function observations(row:UaeProduct,priceSource:string,oldSource:string){
  const values:RetailPriceObservation[]=[];
  if(row.price!=null)values.push({kind:'displayed',amount:row.price,currency:'RUB',source:row.source,evidence:priceSource,observedAt:row.observedAt!});
  if(row.originalPrice!=null)values.push({kind:'old',amount:row.originalPrice,currency:'RUB',source:row.source,evidence:oldSource,observedAt:row.observedAt!});
  row.priceObservations=values;return row;
}
const availability=(state:Obj,offer:Obj={})=>state.available===true?'InStock':state.available===false?'OutOfStock':
  typeof offer.availability==='string'&&/(?:^|\/)(?:InStock|OutOfStock)$/.test(offer.availability)?offer.availability.split('/').pop()!:null;
export function lavkaListingProducts(doc:Document,base:URL):UaeProduct[]{
  const main=doc.querySelector('main');if(!main||main.querySelector('[data-testid="product-card-header"]'))return [];
  const rows=products(doc),out:UaeProduct[]=[],seen=new Set<string>(),at=new Date().toISOString();
  for(const card of main.querySelectorAll('[data-testid="product-card"]')){
    if(card.closest('[data-testid="product-upsale"],[data-testid^="cart_item_"],[class*="recommend" i]'))continue;
    const url=lavkaProductUrl(card.querySelector('a[href]')?.getAttribute('href'),base);if(!url||seen.has(url))continue;
    const id=sku(card.closest('[data-testid^="product-id-"]')?.getAttribute('data-testid')?.slice(11));
    const state=stateFor(rows,url,base,id),name=txt(card,'h3',300)??clean(card.querySelector('img[alt]')?.getAttribute('alt'),300)??stateName(state);
    if(!name)continue;seen.add(url);
    const row=baseRow(url,name,'listing',id??sku(state.id),at);
    const visible=money(txt(card,'[data-testid="price-text"]')),old=money(txt(card,'[data-testid="price-old-text"]'));
    row.price=visible??statePrice(state,'currentPrice');row.originalPrice=old??statePrice(state,'oldPrice');
    if(row.originalPrice!=null&&row.price!=null&&row.originalPrice<=row.price)row.originalPrice=null;
    row.availability=availability(state);
    const amount=clean(state.amount,100);if(amount)row.specifications['Количество / вес']=amount;
    row.brand=clean(state.brand,200);
    row.image=image(card.querySelector('img')?.getAttribute('src'),base)??image(obj(state.snippetImage).url,base);
    row.images=row.image?[row.image]:[];
    row.sourceUrl=base.origin+base.pathname;
    out.push(observations(row,visible!==null?'listing.price-text':'listing.product-state',old!==null?'listing.price-old-text':'listing.product-state'));
  }
  return out;
}
export function lavkaProductPage(doc:Document,base:URL):UaeProduct|null{
  const url=lavkaProductUrl(base.href,base);if(!url)return null;
  const main=doc.querySelector('main'),header=main?.querySelector('[data-testid="product-card-header"]'),info=main?.querySelector('[data-testid="product-info"]');
  if(!main||!header||!info)return null;
  const heading=txt(header,'[data-testid="product-title"],h1',300);
  if(!heading)return null;
  const state=stateFor(products(doc),url,base),ld=ldProduct(doc,url,base),offer=obj(ld.offers);
  // A stale SPA route must not be assigned the previous card's data.
  const title=clean(ld.name,300)??stateName(state);
  if(!title||title!==heading)return null;
  if(stateName(state)&&stateName(state)!==heading&&clean(ld.name,300)!==heading)return null;
  const consistent=stateName(state)===heading?state:{};
  const row=baseRow(url,heading,'product',sku(consistent.id),new Date().toISOString());
  const bar=info.querySelector('[data-testid="add-to-cart-bar"]')??info;
  const shown=money(txt(bar,'[data-testid="price-text"]')),old=money(txt(bar,'[data-testid="price-old-text"]'));
  const ldPrice=offer.priceCurrency==='RUB'?number(offer.price):null;
  row.price=shown??ldPrice??statePrice(consistent,'currentPrice');
  row.originalPrice=old??statePrice(consistent,'oldPrice');
  if(row.originalPrice!=null&&row.price!=null&&row.originalPrice<=row.price)row.originalPrice=null;
  row.availability=/раскупили/i.test(txt(bar,'[data-testid="snippet-control"]')??'')?'OutOfStock':availability(consistent,offer);
  row.description=txt(info,'[data-testid="product-page-marketing-description"]')??clean(ld.description)??clean(consistent.description);
  row.brand=clean(obj(ld.brand).name,200)??clean(consistent.brand,200);
  const amount=txt(header,'[data-testid="product-amount"]',100)??clean(consistent.amount,100)??clean(obj(ld.weight).value,100);
  if(amount)row.specifications['Количество / вес']=amount;
  const allowed=new Set(['Полный состав','Срок годности, условия хранения','Производитель, страна','Особенности производства','Бренд']);
  for(const item of arr(consistent.descriptionBlocks)){
    const b=obj(item),k=clean(b.title,100),v=clean(b.value);
    if(b.type!=='text'||!k||!v||!allowed.has(k))continue;
    if(k==='Полный состав')row.composition=v;else row.specifications[k]=v;
  }
  for(const el of info.querySelectorAll('[data-testid^="description-item-"]')){
    const k=txt(el,'h3',100);if(!k||!allowed.has(k))continue;
    const textRoot=el.querySelector('h3')?.parentElement;
    const raw=clean(textRoot?.textContent);
    const v=raw?.startsWith(k)?clean(raw.slice(k.length)):null;
    if(v){if(k==='Полный состав')row.composition=v;else row.specifications[k]=v;}
  }
  row.composition=txt(info,'[data-testid="ingredients-block"]')??row.composition;
  row.brand=row.brand??row.specifications['Бренд']??null;
  const nutrition=obj(obj(consistent.options).ingredients);
  for(const raw of arr(nutrition.pfcTraits)){
    const trait=obj(raw),key=clean(trait.title,30);if(!key||!['calories','protein','fat','carbohydrate'].includes(String(trait.id)))continue;
    for(const [basis,label] of [['per100g','На 100 г'],['perPortion','Вся порция']] as const){
      const value=clean(obj(trait.measures)[basis],40);if(value)row.specifications[label+' · '+key]=value;
    }
  }
  for(const [basis,label] of [['per100g','На 100 г'],['perPortion','Вся порция']] as const){
    const block=info.querySelector('[data-testid="traits-list-'+basis+'"]');if(!block)continue;
    for(const dd of block.querySelectorAll('dd')){
      const key=clean(dd.previousElementSibling?.textContent,30),v=clean(dd.textContent,40);
      if(key&&v)row.specifications[label+' · '+key]=v;
    }
  }
  const ldImages=typeof ld.image==='string'?[ld.image]:arr(ld.image);
  row.images=[...new Set([...Array.from(main.querySelectorAll('[data-testid="product-card-content"] img[data-testid="product-image-item"]')).map(el=>el.getAttribute('src')),
    ...ldImages,...arr(consistent.imageUrlTemplates)].map(x=>image(x,base)).filter((v):v is string=>!!v))];
  row.image=row.images[0]??null;
  row.detailsStatus='unconfirmed';
  return observations(row,shown!==null?'product.price-text':ldPrice!==null?'product.json-ld.offer':'product.product-state',old!==null?'product.price-old-text':'product.product-state');
}
