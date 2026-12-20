import type {RecordingReadView} from './recording-store';
import {describeAli,aliJsonHeader,aliJsonProject,aliSellerMissingFields,aliMarkdownHeader,aliMarkdownSeller,aliMarkdownProductsHeader,aliMarkdownProduct,type AliProduct,type AliSeller,type AliFormat} from './aliexpress';
import type {AliTask} from './aliexpress-session';
import {createAliSummary,type AliRecordingMeta} from './aliexpress-session-model';
import {createCollectionNaming} from './collection-filename';
import {moscowDate} from './customs';
import {needsExportRate,readExportRate} from './customs-export-rate';
import {BlobWriter,buildJsonCollectionPagesWithManifest,verifiedExportCountManifest,type JsonExportCountManifest} from './json-collection';
import {createWorkBudget} from './cooperative-work';
import {scanRecording,mapRecordingPages} from './recording-export-pages';

export async function exportAliRecordingPages(view:RecordingReadView<AliRecordingMeta>,format:AliFormat,ru:boolean){
  const products=view.collection<AliProduct>('products'),sellers=view.collection<AliSeller>('sellers'),tasks=view.collection<AliTask>('tasks');
  if(!products.count&&!sellers.count)throw Error('EMPTY_RECORDING');
  const budget=createWorkBudget(),summary=createAliSummary(view.meta),naming=createCollectionNaming('AliExpress',view.meta.startedAt);
  const date=moscowDate();let needsRate=false;
  await scanRecording(products,p=>{
    summary.addProduct(p);naming.addItem(describeAli(p));
    if(!needsRate)needsRate=needsExportRate(p,date);
  },budget);
  await scanRecording(sellers,s=>naming.addSeller(s),budget);
  await scanRecording(tasks,t=>summary.addTask(t),budget);
  const rate=needsRate?await readExportRate(date):null,collection=summary.finish();
  let data:Blob,countManifest:JsonExportCountManifest|undefined;
  if((format==='json'||format==='toon')){
    const result=await buildJsonCollectionPagesWithManifest({
    header:aliJsonHeader(collection),
    headerArrays:[
      {key:'sellers',count:sellers.count,pages:sellers.pages()},
      {key:'sellerMissingFields',count:sellers.count,pages:mapRecordingPages(sellers,aliSellerMissingFields)},
    ],
    pages:products.pages(),count:products.count,project:aliJsonProject(rate),
    },{status:view.meta.paused?'paused':view.meta.active?'running':'stopped',scope:'market:aliexpress',revision:view.revision},budget,format);
    data=result.blob;countManifest=result.manifest;
  }
  else{
    const writer=new BlobWriter('text/markdown;charset=utf-8');
    writer.append(aliMarkdownHeader(sellers.count,collection).join('\n'));
    let sellerCount=0,productCount=0;
    await scanRecording(sellers,s=>{writer.append('\n'+aliMarkdownSeller(s).join('\n'));sellerCount++;},budget);
    writer.append('\n'+aliMarkdownProductsHeader(products.count).join('\n'));
    await scanRecording(products,p=>{writer.append('\n'+aliMarkdownProduct(p,rate).join('\n'));productCount++;},budget);
    data=writer.finish();
    countManifest=verifiedExportCountManifest({expected:products.count,written:productCount},[{key:'sellers',expected:sellers.count,written:sellerCount}],{
      status:view.meta.paused?'paused':view.meta.active?'running':'stopped',scope:'market:aliexpress',revision:view.revision,
    });
  }
  return {data,name:naming.finish(format,ru),...(countManifest?{countManifest}:{})};
}
export async function preparePagedAliRecording(id:string,format:AliFormat,ru:boolean){
  const {openRecordingCollections}=await import('./recording-repository');
  const view=await openRecordingCollections<AliRecordingMeta>('aliSession',[{name:'products'},{name:'sellers'},{name:'tasks',optional:true}],id);
  if(!view)throw Error('RECORDING_STORAGE_EXPORT_CHANGED');
  return exportAliRecordingPages(view,format,ru);
}
