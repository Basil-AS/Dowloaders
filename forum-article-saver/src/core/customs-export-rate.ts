import { browser } from 'wxt/browser';
import { customsInput,moscowDate,validRate,type CustomsRate } from './customs';
import type { Product } from './price-watch';
/** A bulk export uses a single dated cache entry, not N network requests.
 * Historical cards are never assigned today's exchange rate. */
export async function exportRate(products:readonly Product[]):Promise<CustomsRate|null>{
  const date=moscowDate();
  const needsRate=products.some(p=>{
    const stamp='capturedAt' in p?p.capturedAt:p.observedAt;
    const at=Date.parse(stamp??'');
    if(!Number.isFinite(at)||moscowDate(at)!==date||'source' in p&&p.source==='listing')return false;
    const input=customsInput(p);
    return input.automatic&&input.quoteRub==null&&input.priceRub!=null;
  });
  if(!needsRate)return null;
  try{
    const saved=(await browser.storage.local.get('customs:cbr-rate'))['customs:cbr-rate'] as CustomsRate|undefined;
    return validRate(saved,date)?saved:null;
  }catch{return null;}
}
