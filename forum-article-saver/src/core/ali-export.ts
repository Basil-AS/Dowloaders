import {describeAli,formatAliFile,type AliCapture,type AliFormat} from './aliexpress';
import type {AliSession} from './aliexpress-session';
import {summarizeAli} from './aliexpress-session-model';
import {prepareMarketExport} from './market-export';

export async function prepareAliExport(p:AliCapture|AliSession,format:AliFormat,ru:boolean){
  if(!p.products.length&&!p.sellers.length)throw Error('EMPTY_RECORDING');
  return prepareMarketExport('AliExpress',p,format,ru,describeAli,
    rate=>formatAliFile(p.products,p.sellers,format,'active' in p?summarizeAli(p):undefined,rate));
}
