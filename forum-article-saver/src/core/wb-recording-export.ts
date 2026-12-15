import type {RecordingCollection,RecordingReadView,RecordingValue} from './recording-store';
import {describeWb,wbJsonHeader,wbJsonProject,wbMarkdownProduct,wbMarkdownSeller,type WbProduct,type WbSeller} from './wildberries';
import type {WbTask} from './wildberries-session';
import {createWbSummary,type WbRecordingMeta} from './wildberries-session-model';
import {createCollectionNaming} from './collection-filename';
import {moscowDate} from './customs';
import {needsExportRate,readExportRate} from './customs-export-rate';
import {BlobWriter,buildJsonCollectionPages} from './json-collection';
import {createWorkBudget} from './cooperative-work';

async function scan<M extends RecordingValue,T>(collection:RecordingCollection<M,T>,visit:(row:T)=>void,budget:ReturnType<typeof createWorkBudget>){
  let count=0;
  for await(const page of collection.pages())for(const row of page){
    if(count++>=collection.count)throw Error('JSON_COLLECTION_COUNT');
    visit(row);
    const pause=budget.checkpoint();if(pause)await pause;
  }
  if(count!==collection.count)throw Error('JSON_COLLECTION_COUNT');
}

export async function exportWbRecordingPages(view:RecordingReadView<WbRecordingMeta>,format:'json'|'md',ru:boolean){
  const products=view.collection<WbProduct>('products'),sellers=view.collection<WbSeller>('sellers'),tasks=view.collection<WbTask>('tasks');
  if(!products.count&&!sellers.count)throw Error('EMPTY_RECORDING');
  const budget=createWorkBudget(),summary=createWbSummary(view.meta),naming=createCollectionNaming('Wildberries',view.meta.startedAt);
  const date=moscowDate();let needsRate=false;
  await scan(products,p=>{
    summary.addProduct(p);naming.addItem(describeWb(p));
    if(!needsRate)needsRate=needsExportRate(p,date);
  },budget);
  await scan(sellers,s=>{summary.addSeller(s);naming.addSeller(s);},budget);
  await scan(tasks,t=>summary.addTask(t),budget);
  const rate=needsRate?await readExportRate(date):null;
  let data:Blob;
  if(format==='json')data=await buildJsonCollectionPages({
    header:{...wbJsonHeader(),collection:summary.finish()},
    headerArrays:[{key:'sellers',count:sellers.count,pages:sellers.pages()}],
    pages:products.pages(),count:products.count,project:wbJsonProject(rate),
  },budget);
  else{
    const writer=new BlobWriter('text/markdown;charset=utf-8');
    writer.append('# Wildberries\n');
    await scan(products,p=>writer.append('\n'+wbMarkdownProduct(p,rate).join('\n')),budget);
    await scan(sellers,s=>writer.append('\n'+wbMarkdownSeller(s).join('\n')),budget);
    data=writer.finish();
  }
  return {data,name:naming.finish(format,ru)};
}
export async function preparePagedWbRecording(id:string,format:'json'|'md',ru:boolean){
  const {openRecordingCollections}=await import('./recording-repository');
  const view=await openRecordingCollections<WbRecordingMeta>('wbSession',[{name:'products'},{name:'sellers'},{name:'tasks'}],id);
  if(!view)throw Error('RECORDING_STORAGE_EXPORT_CHANGED');
  return exportWbRecordingPages(view,format,ru);
}
