import { isOzonUrl } from './ozon-routes';
import { aliKind } from './aliexpress-routes';
import { wbKind } from './wildberries-routes';
import { UAE_MARKETS,uaeMarketFromUrl } from './retail-routes';

export const marketplaces = {
  lavka:{label:UAE_MARKETS.lavka.label,state:'lavka',matches:(url?:string)=>urlMatches(url,'lavka')},
  ozon: {label:'Ozon', state:'ozon', matches:isOzonUrl},
  ggsel:{label:UAE_MARKETS.ggsel.label,state:'ggsel',matches:(url?:string)=>urlMatches(url,'ggsel')},
  plati:{label:UAE_MARKETS.plati.label,state:'plati',matches:(url?:string)=>urlMatches(url,'plati')},
  yandexmarket:{label:UAE_MARKETS.yandexmarket.label,state:'yandexmarket',matches:(url?:string)=>urlMatches(url,'yandexmarket')},
  ali: {label:'AliExpress', state:'aliexpress', matches:aliKind},
  wb: {label:'Wildberries', state:'wildberries', matches:wbKind},
  jumbo:{label:UAE_MARKETS.jumbo.label,state:'jumbo',matches:(url?:string)=>urlMatches(url,'jumbo')},
  carrefour:{label:UAE_MARKETS.carrefour.label,state:'carrefour',matches:(url?:string)=>urlMatches(url,'carrefour')},
  virgin:{label:UAE_MARKETS.virgin.label,state:'virgin',matches:(url?:string)=>urlMatches(url,'virgin')},
  sharafdg:{label:UAE_MARKETS.sharafdg.label,state:'sharafdg',matches:(url?:string)=>urlMatches(url,'sharafdg')},
  emax:{label:UAE_MARKETS.emax.label,state:'emax',matches:(url?:string)=>urlMatches(url,'emax')},
  noon:{label:UAE_MARKETS.noon.label,state:'noon',matches:(url?:string)=>urlMatches(url,'noon')},
  amazon:{label:UAE_MARKETS.amazon.label,state:'amazon',matches:(url?:string)=>urlMatches(url,'amazon')},
  ulybka:{label:UAE_MARKETS.ulybka.label,state:'ulybka',matches:(url?:string)=>urlMatches(url,'ulybka')},
  perekrestok:{label:UAE_MARKETS.perekrestok.label,state:'perekrestok',matches:(url?:string)=>urlMatches(url,'perekrestok')},
  vkusvill:{label:UAE_MARKETS.vkusvill.label,state:'vkusvill',matches:(url?:string)=>urlMatches(url,'vkusvill')},
  dns:{label:UAE_MARKETS.dns.label,state:'dns',matches:(url?:string)=>urlMatches(url,'dns')},
  citilink:{label:UAE_MARKETS.citilink.label,state:'citilink',matches:(url?:string)=>urlMatches(url,'citilink')},
};
export type MarketId = keyof typeof marketplaces;
export type UaeMarketId=keyof typeof UAE_MARKETS;
function urlMatches(url:string|undefined,id:UaeMarketId){
  return uaeMarketFromUrl(url??'')===id;
}
export function detectMarketplace(url?:string): MarketId|null {
  // Hosts in the registry are disjoint. Resolve the common retail registry
  // once, instead of reparsing the same address for every retail adapter.
  if(isOzonUrl(url))return 'ozon';
  const retail=uaeMarketFromUrl(url??'');if(retail)return retail;
  if(aliKind(url))return 'ali';
  if(wbKind(url))return 'wb';
  return null;
}
