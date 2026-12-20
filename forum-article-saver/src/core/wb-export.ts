import {describeWb,formatWbFile,wbJsonHeader,wbJsonProject,type WbCapture} from './wildberries';
import type {WbSession} from './wildberries-session';
import {summarizeWb} from './wildberries-session-model';
import {prepareMarketExport} from './market-export';
import {buildJsonCollectionPagesWithManifest} from './json-collection';

export async function prepareWbExport(p:WbCapture|WbSession,format:'md'|'json'|'toon',ru:boolean){
  if(!p.products.length&&!p.sellers.length)throw Error('EMPTY_RECORDING');
  return prepareMarketExport('Wildberries',p,format,ru,describeWb,async rate=>{
    const collection='active' in p?summarizeWb(p):undefined;
    if(format!=='json'&&format!=='toon')return formatWbFile(p.products,p.sellers,format,collection,rate);
    const result=await buildJsonCollectionPagesWithManifest({
      header:{...wbJsonHeader(),...(collection?{collection}:{})},
      headerArrays:[{key:'sellers',count:p.sellers.length,pages:[p.sellers]}],
      pages:[p.products],count:p.products.length,project:wbJsonProject(rate),
    },{scope:'market:wildberries'},undefined,format);
    return {data:result.blob,countManifest:result.manifest};
  });
}
