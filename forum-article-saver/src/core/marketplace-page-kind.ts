import type {MarketId} from './marketplaces';
import {ozonSku} from './ozon-routes';
import {ozonListingType} from './ozon-listing';
import {aliKind} from './aliexpress-routes';
import {wbKind} from './wildberries-routes';
import {UAE_MARKETS,uaeListingMarket,uaeProductKey,type UaeMarketId} from './uae-marketplaces';

export type MarketplacePageKind='product'|'store'|'listing';

/** Classify known provider routes for compact source context and product-only UI. */
export function marketplacePageKind(id:MarketId,url:string|undefined):MarketplacePageKind|null{
  if(!url)return null;
  if(id==='ozon')return ozonSku(url)?'product':ozonListingType(url)?'listing':null;
  if(id==='ali')return aliKind(url);
  if(id==='wb')return wbKind(url);
  if(id in UAE_MARKETS){
    const retailId=id as UaeMarketId;
    return uaeProductKey(url,retailId)?'product':uaeListingMarket(url)===retailId?'listing':null;
  }
  return null;
}
