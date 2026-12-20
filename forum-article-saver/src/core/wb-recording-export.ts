import type {RecordingReadView} from './recording-store';
import {scanRecording} from './recording-export-pages';
import {describeWb,wbJsonHeader,wbJsonProject,wbMarkdownProduct,wbMarkdownSeller,type WbProduct,type WbSeller} from './wildberries';
import type {WbTask} from './wildberries-session';
import {createWbSummary,type WbRecordingMeta} from './wildberries-session-model';
import {createCollectionNaming} from './collection-filename';
import {moscowDate} from './customs';
import {needsExportRate,readExportRate} from './customs-export-rate';
import {BlobWriter,buildJsonCollectionPagesWithManifest,verifiedExportCountManifest,type JsonExportCountManifest} from './json-collection';
import {createWorkBudget} from './cooperative-work';

export async function exportWbRecordingPages(view:RecordingReadView<WbRecordingMeta>,format:'json'|'md'|'toon',ru:boolean){
  const products=view.collection<WbProduct>('products'),sellers=view.collection<WbSeller>('sellers'),tasks=view.collection<WbTask>('tasks');
  if(!products.count&&!sellers.count)throw Error('EMPTY_RECORDING');
  const budget=createWorkBudget(),summary=createWbSummary(view.meta),naming=createCollectionNaming('Wildberries',view.meta.startedAt);
  const date=moscowDate();let needsRate=false;
  await scanRecording(products,p=>{
    summary.addProduct(p);naming.addItem(describeWb(p));
    if(!needsRate)needsRate=needsExportRate(p,date);
  },budget);
  await scanRecording(sellers,s=>{summary.addSeller(s);naming.addSeller(s);},budget);
  await scanRecording(tasks,t=>summary.addTask(t),budget);
  const rate=needsRate?await readExportRate(date):null;
  let data:Blob,countManifest:JsonExportCountManifest|undefined;
  if((format==='json'||format==='toon')){
    const result=await buildJsonCollectionPagesWithManifest({
    header:{...wbJsonHeader(),collection:summary.finish()},
    headerArrays:[{key:'sellers',count:sellers.count,pages:sellers.pages()}],
    pages:products.pages(),count:products.count,project:wbJsonProject(rate),
    },{status:view.meta.paused?'paused':view.meta.active?'running':'stopped',scope:'market:wildberries',revision:view.revision},budget,format);
    data=result.blob;countManifest=result.manifest;
  }
  else{
    const writer=new BlobWriter('text/markdown;charset=utf-8');
    writer.append('# Wildberries\n');
    let productCount=0,sellerCount=0;
    await scanRecording(products,p=>{writer.append('\n'+wbMarkdownProduct(p,rate).join('\n'));productCount++;},budget);
    await scanRecording(sellers,s=>{writer.append('\n'+wbMarkdownSeller(s).join('\n'));sellerCount++;},budget);
    data=writer.finish();
    countManifest=verifiedExportCountManifest({expected:products.count,written:productCount},[{key:'sellers',expected:sellers.count,written:sellerCount}],{
      status:view.meta.paused?'paused':view.meta.active?'running':'stopped',scope:'market:wildberries',revision:view.revision,
    });
  }
  return {data,name:naming.finish(format,ru),...(countManifest?{countManifest}:{})};
}
export async function preparePagedWbRecording(id:string,format:'json'|'md'|'toon',ru:boolean){
  const {openRecordingCollections}=await import('./recording-repository');
  const view=await openRecordingCollections<WbRecordingMeta>('wbSession',[{name:'products'},{name:'sellers'},{name:'tasks'}],id);
  if(!view)throw Error('RECORDING_STORAGE_EXPORT_CHANGED');
  return exportWbRecordingPages(view,format,ru);
}
