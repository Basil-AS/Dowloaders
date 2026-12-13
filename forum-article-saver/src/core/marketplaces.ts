import { isOzonUrl } from './ozon';
import { aliKind } from './aliexpress';
import { wbKind } from './wildberries';

export const marketplaces = {
  ozon: {label:'Ozon', state:'ozon', matches:isOzonUrl},
  ali: {label:'AliExpress', state:'aliexpress', matches:aliKind},
  wb: {label:'Wildberries', state:'wildberries', matches:wbKind},
};
export type MarketId = keyof typeof marketplaces;
export function detectMarketplace(url?:string): MarketId|null {
  return (Object.keys(marketplaces) as MarketId[]).find(id=>marketplaces[id].matches(url)) ?? null;
}
