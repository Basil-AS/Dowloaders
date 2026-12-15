import {formatWbFile,type WbCapture} from './wildberries';
import type {WbSession} from './wildberries-session';
import {summarizeWb} from './wildberries-session-model';
import {prepareMarketExport} from './market-export';

export async function prepareWbExport(p:WbCapture|WbSession,format:'md'|'json',ru:boolean){
  if(!p.products.length&&!p.sellers.length)throw Error('EMPTY_RECORDING');
  return prepareMarketExport('Wildberries',p,format,ru,item=>({title:item.title,id:item.id,categories:item.categories?.map(c=>c.name)}),
    rate=>formatWbFile(p.products,p.sellers,format,'active' in p?summarizeWb(p):undefined,rate));
}
