/** Shared, non-destructive commerce export diagnostics. Presence is not
 * verification against a live page. Missing data must never become zero,
 * a domestic-delivery assertion or an invented field-level source. */
export type FieldState='present'|'unknown'|'deferred'|'unsupported';
export type FieldMap=Readonly<Record<string,readonly string[]>>;
export interface QualityWarning {code:string;fields:string[]}
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
export function fieldValue(record:unknown,path:string):unknown{
  let current=record;
  for(const key of path.split('.')){
    if(!current||typeof current!=='object'||!own(current,key))return undefined;
    current=(current as Record<string,unknown>)[key];
  }
  return current;
}
export function filled(value:unknown):boolean{
  if(value==null)return false;
  if(typeof value==='number')return Number.isFinite(value);
  if(typeof value==='string')return !!value.trim();
  if(Array.isArray(value))return value.some(filled);
  if(typeof value==='object')return Object.values(value).some(filled);
  return typeof value==='boolean';
}
export const OZON_FIELDS:FieldMap=Object.fromEntries([
  'sku','url','title','price','cardPrice','currency','available','rating','reviewCount','brand','description','composition',
  'characteristics','images','originalPrice','variants','deliveries','couponTerms','seller.name','seller.url','seller.sellerId','seller.sellerType','seller.storefrontUrl','seller.identityEvidence',
  'seller.rating','seller.tenure','seller.orders','seller.ordersCount','seller.premium','seller.premiumDescription',
  'seller.reviewCount','seller.productAverageRating','seller.verifiedBrands','seller.subscribersCount',
  'breadcrumbs','customsPayment','purchasesCount','questionsCount','globalDelivery','alternativeOffersCount','pricing.total'
].map(key=>[key,[key]]));
export const ALI_FIELDS:FieldMap={
  id:['id'],url:['url'],title:['title'],price:['price'],currency:['currency'],available:[],stockCount:['stockCount'],cardPrice:[],couponPrice:['couponPrice'],
  originalPrice:['originalPrice'],rating:['rating'],reviewCount:['reviewCount'],brand:['brand'],description:['description'],
  composition:['composition'],characteristics:['characteristics'],images:[],variants:[],selectedOptions:['selectedOptions'],deliveries:['deliveries'],couponTerms:['couponTerms','coupons'],
  sellerId:['storeId'],purchasesCount:['ordersCount'],questionsCount:[],customsPayment:['customsPayment'],'pricing.total':['pricing.total']
};
export const WB_FIELDS:FieldMap={
  id:['id'],url:['url'],title:['title'],price:['price'],listingPrice:['listingPrice'],listingPriceBasis:['listingPriceBasis'],currency:['currency'],available:['available'],walletPrice:['walletPrice'],
  originalPrice:['originalPrice'],rating:['rating'],ratingCount:['ratingsCount'],reviewCount:[],brand:['brand'],description:['description'],
  composition:['composition'],characteristics:['characteristics'],images:['imageUrls'],variants:['variants'],deliveries:['delivery','deliveryCostLabel'],
  couponTerms:[],sellerId:['sellerId'],sellerName:['sellerName'],sellerRating:['sellerRating'],purchasesCount:[],questionsCount:['questionsCount'],customsPayment:['customsPayment'],'pricing.total':['pricing.total']
};
export const RETAIL_FIELDS:FieldMap={
  sku:['sku'],url:['url'],title:['name'],price:['price'],currency:['currency'],available:['availability'],originalPrice:['originalPrice'],
  rating:['rating'],ratingCount:['ratingCount'],reviewCount:['reviewCount'],brand:['brand'],description:['description'],composition:['composition'],
  characteristics:['specifications'],images:['images','image'],variants:[],deliveries:[],deliveryCosts:['deliveryCosts'],shippingDetails:['shippingDetails'],couponTerms:[],sellerId:[],
  purchasesCount:[],questionsCount:[],customsPayment:[]
};
export const YANDEX_FIELDS:FieldMap={...RETAIL_FIELDS,marketSku:['marketSku'],sellerId:['sellerId'],sellerName:['sellerName'],sellerRating:['sellerRating'],sellerTenure:['sellerTenureLabel'],sellerOrders:['sellerOrdersLabel'],sellerRatingCount:['sellerRatingCountLabel'],displayedPrice:['displayedPrice'],payPrice:['payPrice'],discountPrice:['discountPrice'],basePrice:['basePrice'],structuredOfferPrice:['structuredOfferPrice'],deliveries:['deliveries'],deliveryCosts:['deliveryCosts'],couponLabels:['couponLabels'],purchasesCount:['purchasesCount'],purchasesLabel:['purchasesLabel'],questionsCount:['questionsCount'],stockCount:['stockCount'],crossBorder:['crossBorder']};
export const DIGITAL_FIELDS:FieldMap={...RETAIL_FIELDS,displayedPrice:['displayedPrice'],displayedPriceBasis:['displayedPriceBasis'],displayedPriceLabel:['displayedPriceLabel'],sellerId:['sellerId'],sellerName:['sellerName'],sellerRating:['sellerRating'],sellerOrders:['sellerOrdersLabel'],sellerRatingCount:['sellerRatingCountLabel'],purchasesCount:['purchasesCount'],purchasesLabel:['purchasesLabel'],reviewCountLabel:['reviewCountLabel'],optionGroups:['optionGroups']};
export interface Measures{
  declaredVolumeMl:number|null;declaredNetMassG:number|null;unitsPerPack:number|null;
  totalVolumeMl:number|null;totalNetMassG:number|null;
  regularPricePer100Ml:number|null;regularPricePer100G:number|null;regularPricePerItem:number|null;currency:string|null;
}
type Spec={name:string;values:string[]};
function specs(record:unknown):Spec[]{
  const list=fieldValue(record,'characteristics');
  if(Array.isArray(list))return list.flatMap(raw=>{
    const name=fieldValue(raw,'name'),v=fieldValue(raw,'values')??fieldValue(raw,'value');
    return typeof name==='string'?[{name,values:(Array.isArray(v)?v:[v]).filter((s):s is string=>typeof s==='string')}]:[];
  });
  const map=fieldValue(record,'specifications');
  return map&&typeof map==='object'&&!Array.isArray(map)?Object.entries(map).flatMap(([name,value])=>typeof value==='string'?[{name,values:[value]}]:[]):[];
}
const label=(s:string)=>s.toLowerCase().replace(/ё/g,'е').trim();
const unique=(values:number[])=>[...new Set(values)];
function quantity(value:string,kind:'volume'|'mass',labelUnit=''):number|null{
  const v=value.trim().toLowerCase().replace(/\u00a0|\u202f|\u2009/g,' ');
  const units=kind==='volume'?'мл|ml|л|l':'кг|kg|г|g';
  const m=v.match(new RegExp('^(\\d+(?: \\d{3})*(?:[.,]\\d+)?)\\s*('+units+')?$','i'));
  if(!m)return null;
  const unit=(m[2]??labelUnit).toLowerCase();if(!new RegExp('^(?:'+units+')$','i').test(unit))return null;
  const n=Number((m[1]??'').replace(/ /g,'').replace(',','.'))*(/^(л|l|кг|kg)$/.test(unit)?1000:1);
  return Number.isFinite(n)&&n>0&&n<=1e9?n:null;
}
function titleQuantities(title:string,kind:'volume'|'mass'){
  const units=kind==='volume'?'мл|ml|л|l':'кг|kg|г|g';
  const out:number[]=[];
  for(const m of title.matchAll(new RegExp('(?:^|[^\\p{L}\\p{N}.,])([0-9]+(?:[.,][0-9]+)?)\\s*('+units+')(?=$|[^\\p{L}\\p{N}])','giu'))){
    const value=quantity(m[1]+' '+m[2],kind);if(value!=null)out.push(value);
  }
  return unique(out);
}
export function inspectCommerce(record:unknown,fields:FieldMap,deferred=false){
  const fieldStates:Record<string,FieldState>={};
  for(const [name,paths] of Object.entries(fields)){
    fieldStates[name]=!paths.length?'unsupported':paths.some(p=>name==='composition'?!!compositionText(fieldValue(record,p)):filled(fieldValue(record,p)))?'present':
      deferred&&/^(description|composition|characteristics)$/.test(name)?'deferred':'unknown';
  }
  const warnings:QualityWarning[]=[];
  const warn=(code:string,...fields:string[])=>warnings.push({code,fields});
  const name=String(fieldValue(record,'title')??fieldValue(record,'name')??'');
  const seller=fieldValue(record,'seller.name')??fieldValue(record,'sellerName');
  if(typeof seller==='string'&&/(?:…|\.{3})\s*$/.test(seller))warn('SELLER_NAME_TRUNCATED','seller.name');
  if(fieldValue(record,'sellerIdentityIssue'))warn('SELLER_LINK_NOT_PROFILE','seller.url');
  if(filled(fieldValue(record,'cardPriceLabel'))&&!filled(fieldValue(record,'cardPrice')))warn('CONDITIONAL_LABEL_WITHOUT_PRICE','cardPrice','cardPriceLabel');
  if(!filled(fieldValue(record,'composition'))&&/(?:^|[.!?\n\r]\s*)(?:состав(?:\s*\(inci\))?|ингредиенты|ingredients|composition|inci)\s*:/im.test(String(fieldValue(record,'description')??'')))warn('COMPOSITION_LABEL_IN_DESCRIPTION','composition','description');
  const properties=specs(record);
  // Report explicit, narrow conflicts. A warning is not a determination that
  // a seller's description is false or that the parser caused the mismatch.
  const propertyText=(re:RegExp)=>properties.filter(p=>re.test(label(p.name))).flatMap(p=>p.values).join(' ');
  const description=String(fieldValue(record,'description')??'');
  const forms=(s:string)=>[...new Set((s.toLowerCase().match(/(?:стик|ролик|спрей|аэрозоль|шариковый)/g)??[]).map(v=>v==='шариковый'?'ролик':v==='аэрозоль'?'спрей':v))];
  const explicitForm=forms(propertyText(/^(?:формат|форма)(?: дезодоранта| выпуска| товара)?$/i));
  const describedForm=forms(name+' '+description);
  if(explicitForm.length===1&&describedForm.length===1&&explicitForm[0]!==describedForm[0])warn('POSSIBLE_FORM_CONFLICT','description','characteristics');
  const hours=(s:string)=>[...new Set([...s.matchAll(/(?:^|[^\d])([1-9]\d{0,2})\s*(?:час(?:а|ов)?|ч\.?|hours?|hrs?)(?=\s|$|[.,;])/gi)].map(m=>Number(m[1])))];
  const declaredHours=hours(propertyText(/^(?:продолжительность|время|срок) действия$/i));
  const namedHours=hours(name+' '+description);
  if(declaredHours.length===1&&namedHours.length===1&&declaredHours[0]!==namedHours[0])warn('POSSIBLE_DURATION_CONFLICT','description','characteristics');
  const scent=propertyText(/^(?:аромат|запах|fragrance|scent)$/i);
  const unscented=(s:string)=>/без (?:запаха|отдуш(?:ки|ек)|аромата)|fragrance[ -]free|unscented/i.test(s);
  const scented=(s:string)=>!unscented(s)&&/парфюмированн|с отдушкой|с ароматом|perfumed|fragranced/i.test(s);
  if((scented(name)&&unscented(scent+' '+description))||(unscented(name)&&scented(scent+' '+description)))warn('POSSIBLE_SCENT_LABEL_CONFLICT','title','description','characteristics');
  if(/крем|эмульсия|сыворотка|ретинол|церамид|керамид|ниацинамид|мочевин|пантенол|cream|serum|retinol|ceramide/i.test(scent))warn('SCENT_FIELD_MAY_DESCRIBE_DIFFERENT_FORMULA','characteristics');
  const formula=String(fieldValue(record,'composition')??'');
  if(/без (?:отдушек|отдушки|ароматизаторов)|fragrance[ -]free/i.test(propertyText(/^(?:особенности состава|состав|fragrance)$/i))&&/(?:^|[,;\n])\s*(?:parfum|fragrance|perfume|духи|парфюмерная композиция)\s*(?=$|[,;\n(])/i.test(formula))warn('POSSIBLE_FRAGRANCE_CONFLICT','composition','characteristics');
  const measure=(kind:'volume'|'mass',mode:'declared'|'single'|'total')=>{
    const names=kind==='volume'?'(?:объем(?: товара)?|volume)':'(?:масса нетто|net weight|net mass)';
    const suffix=mode==='declared'?'':mode==='single'?'\\s+(?:одной упаковки|единицы|per unit|per pack)':'';
    const prefix=mode==='total'?'(?:общий |total )':'';
    const units=kind==='volume'?'мл|ml|л|l':'кг|kg|г|g';
    const re=new RegExp('^'+prefix+names+suffix+'(?:\\s*[,(/]\\s*('+units+')\\)?)?$','i');
    return unique(properties.flatMap(p=>{
      const match=label(p.name).match(re);if(!match)return [];
      return p.values.flatMap(v=>{const n=quantity(v,kind,match[1]);return n==null?[]:[n];});
    }));
  };
  const volumes=measure('volume','declared'),masses=measure('mass','declared');
  const counts=unique(properties.filter(p=>/^(?:количество (?:в упаковке|единиц|штук)(?: в упаковке)?|комплектация|units per pack|pack count)(?:,\s*(?:шт\.?|pcs))?$/i.test(label(p.name))).flatMap(p=>p.values.flatMap(v=>{
    const m=v.trim().match(/^(\d+(?: \d{3})*)\s*(шт\.?|pcs)?$/i);if(label(p.name)==='комплектация'&&!m?.[2])return [];const n=m?Number(m[1]?.replace(/ /g,'')):0;return Number.isSafeInteger(n)&&n>0&&n<=100000?[n]:[];
  })));
  const one=(a:number[])=>a.length===1?a[0]!:null;
  const titleCounts=unique([...name.matchAll(/(?:^|[^\d.,])([1-9]\d*)\s*(?:шт\.?|pcs|штук[аи]?)(?=$|[\s,.;)])/gi)].map(m=>Number(m[1])));
  const packExpression=name.match(/(?:^|[^\d.,])([1-9]\d*)\s*[xх×*]\s*(\d+(?:[.,]\d+)?)\s*(мл|ml|л|l|кг|kg|г|g)(?=$|[^\p{L}\p{N}])/iu);
  if(packExpression)titleCounts.push(Number(packExpression[1]));
  const titleCount=one(unique(titleCounts));
  const packConflict=counts.length>1||unique(titleCounts).length>1||(titleCount!=null&&counts.length>0&&!counts.includes(titleCount));
  const unitsPerPack=packConflict?null:one(counts);
  if(packConflict)warn('PACK_COUNT_CONFLICT','title','characteristics');
  const normalized=(kind:'volume'|'mass',declared:number[])=>{
    const per=measure(kind,'single'),total=measure(kind,'total'),title=titleQuantities(name,kind);
    const all=unique([...declared,...per,...total]);
    const conflict=declared.length>1||per.length>1||total.length>1||
      (per.length===1&&total.length===1&&unitsPerPack!=null&&per[0]!*unitsPerPack!==total[0]);
    if(conflict)warn(kind==='volume'?'VOLUME_SPEC_CONFLICT':'NET_MASS_SPEC_CONFLICT','characteristics');
    // A title may refer to a different pack level. Report a possible conflict,
    // never rewrite source values or use a disputed quantity for unit pricing.
    const expected=unique([...all,...(unitsPerPack&&per.length===1?[per[0]!*unitsPerPack]:[])]);
    const packUnit=packExpression?quantity((packExpression[2]??'')+' '+(packExpression[3]??''),kind):null;
    const packTotal=packUnit!=null?packUnit*Number(packExpression?.[1]):null;
    const titleDiff=packTotal!=null&&all.length>0?all.some(n=>n!==packUnit&&n!==packTotal):title.length===1&&expected.length>0&&!expected.includes(title[0]!);
    if(titleDiff)warn(kind==='volume'?'TITLE_VOLUME_DIFFERS':'TITLE_NET_MASS_DIFFERS','title','characteristics');
    const exact=conflict||titleDiff||packConflict?null:one(total)??(unitsPerPack!=null&&per.length===1?per[0]!*unitsPerPack:unitsPerPack===1?one(declared):null);
    return {declared:one(declared),total:exact};
  };
  const volume=normalized('volume',volumes),mass=normalized('mass',masses);
  const price=fieldValue(record,'price'),currency=fieldValue(record,'currency');
  const money=fieldValue(record,'source')!=='listing'&&fieldValue(record,'priceBasis')!=='range_minimum'&&typeof price==='number'&&Number.isFinite(price)&&price>=0&&typeof currency==='string'&&/^[A-Z]{3}$/.test(currency)?price:null;
  const per=(n:number|null,mult:number)=>money!=null&&n!=null&&n>0?Math.round(money*mult/n*100)/100:null;
  const measures:Measures={declaredVolumeMl:volume.declared,declaredNetMassG:mass.declared,unitsPerPack,totalVolumeMl:volume.total,totalNetMassG:mass.total,
    regularPricePer100Ml:per(volume.total,100),regularPricePer100G:per(mass.total,100),regularPricePerItem:per(unitsPerPack,1),currency:money!=null?currency as string:null};
  return {version:1,fieldStates,warnings,measures};
}
export type QualityRow={dataQuality:ReturnType<typeof inspectCommerce>};
export function createQualityCoverage(){
  const fields:Record<string,Record<FieldState,number>>={};
  let total=0,withWarnings=0;
  return {
    add(row:QualityRow){
      total++;if(row.dataQuality.warnings.length)withWarnings++;
      for(const [field,status] of Object.entries(row.dataQuality.fieldStates)){
        const c=fields[field]??={present:0,unknown:0,deferred:0,unsupported:0};c[status]++;
      }
    },
    finish(){return {version:1,total,fields,withWarnings,interpretation:'presence-only; not verified against the complete live source'};},
  };
}
export function qualityCoverage(rows:readonly QualityRow[]){
  const coverage=createQualityCoverage();
  for(const row of rows)coverage.add(row);
  return coverage.finish();
}
export function withCommerceQuality<T extends object>(row:T,fields:FieldMap,deferred=false){
  return {...row,dataQuality:inspectCommerce(row,fields,deferred)};
}

/** A packaging reference is not an ingredient list. Keep the original
 * characteristic in the record, but do not claim a formula was captured. */
function compositionText(value:unknown):string|null{
  if(typeof value!=='string'||!value.trim()||value.length>12000)return null;
  const normalized=value.trim().replace(/\s+/g,' ');
  if(/^(?:(?:см\.?|смотрите|указан[оа]?|указаны|информация)\s+(?:на|в)\s+(?:упаковке|этикетке|вкладыше|инструкции)|(?:see|refer to)\s+(?:the\s+)?(?:packaging|package|label)|not specified|не указан[оа]?|неизвестно)[.! ]*$/i.test(normalized))return null;
  return value;
}

/** Explicit ingredient label only: do not confuse marketing claims with a formula. */
export function labelledComposition(value:string|null):string|null{
  if(!value)return null;
  const match=value.match(/(?:^|[\n\r]|[.!?]\s+)\s*(?:(?:полный\s+)?состав(?:\s*\(inci\))?|ингредиенты|ingredients|composition|inci)(?:\s*[:：]\s*|[ \t]*[\r\n]+\s*)([\s\S]+)/i);
  if(!match?.[1])return null;
  const result=match[1].split(/(?:[\n\r]+|[.!?]\s+)\s*(?:способ применения|применение|меры предосторожности|условия хранения|описание|характеристики|directions|how to use|warnings)\s*[:：]?\s*/i)[0]?.trim();
  return compositionText(result);
}


/** Recover explicitly named formula from captured fields. Never infer a
 * complete formula from beauty/active ingredients or product marketing. */
export function compositionFromRecord(record:unknown):{composition:string|null;compositionSource:string|null}{
  const direct=compositionText(fieldValue(record,'composition'));
  if(direct)return {composition:direct,compositionSource:'explicit'};
  const values=[...new Set(specs(record).filter(p=>/^(?:(?:полный )?состав(?:\s*\(inci\))?|ингредиенты|ingredients|composition|inci)\s*[:：]?$/i.test(label(p.name))).flatMap(p=>p.values))];
  const valid=values.map(compositionText).filter((value):value is string=>value!==null);
  if(valid.length===1)return {composition:valid[0]!,compositionSource:'characteristics'};
  const description=fieldValue(record,'description'),formula=labelledComposition(typeof description==='string'?description:null);
  return {composition:formula,compositionSource:formula?'labelled-description':null};
}
