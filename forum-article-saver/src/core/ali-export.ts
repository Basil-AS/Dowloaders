import {describeAli,formatAliFile,aliJsonHeader,aliJsonProject,aliSellerMissingFields,type AliCapture,type AliFormat} from './aliexpress';
import type {AliSession} from './aliexpress-session';
import {summarizeAli} from './aliexpress-session-model';
import {prepareMarketExport} from './market-export';
import {buildJsonCollectionPagesWithManifest} from './json-collection';

export async function prepareAliExport(p:AliCapture|AliSession,format:AliFormat,ru:boolean){
  if(!p.products.length&&!p.sellers.length)throw Error('EMPTY_RECORDING');
  return prepareMarketExport('AliExpress',p,format,ru,describeAli,async rate=>{
    const collection='active' in p?summarizeAli(p):undefined;
    if(format!=='json'&&format!=='toon')return formatAliFile(p.products,p.sellers,format,collection,rate);
    const result=await buildJsonCollectionPagesWithManifest({
      header:aliJsonHeader(collection),
      headerArrays:[
        {key:'sellers',count:p.sellers.length,pages:[p.sellers]},
        {key:'sellerMissingFields',count:p.sellers.length,pages:[p.sellers.map(aliSellerMissingFields)]},
      ],pages:[p.products],count:p.products.length,project:aliJsonProject(rate),
    },{scope:'market:aliexpress'},undefined,format);
    return {data:result.blob,countManifest:result.manifest};
  });
}
