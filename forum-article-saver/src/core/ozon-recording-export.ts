import type {RecordingReadView} from './recording-store';
import type {OzonRecordingMeta} from './ozon-store';
import type {OzonSession} from './ozon-session';
import {createOzonSellerIndex,createOzonJsonSummary,ozonAuditTarget,ozonJsonProject,ozonProductObservation,ozonProfileObservation,ozonSellerRecord,
  ozonMarkdownHead,ozonMarkdownSeller,ozonMarkdownProduct,ozonMarkdownProductsHead,OZON_PRODUCT_SEPARATOR,type OzonAuditTarget,type OzonProduct,type OzonSeller,type OzonFormat} from './ozon';
import {describeOzon,ozonRecordingCollection} from './ozon-export';
import {createCollectionNaming} from './collection-filename';
import {moscowDate} from './customs';
import {needsExportRate,readExportRate} from './customs-export-rate';
import {BlobWriter,buildJsonCollectionPagesWithManifest,verifiedExportCountManifest,type JsonExportCountManifest} from './json-collection';
import {createWorkBudget} from './cooperative-work';
import {scanRecording} from './recording-export-pages';

async function* sellerPages(sellers:Map<string,OzonSeller>){
  let page:ReturnType<typeof ozonSellerRecord>[]=[];
  for(const entry of sellers){
    page.push(ozonSellerRecord(entry));
    if(page.length===128){yield page;page=[];}
  }
  if(page.length)yield page;
}

export async function exportOzonRecordingPages(view:RecordingReadView<OzonRecordingMeta>,format:OzonFormat,ru:boolean){
  const products=view.collection<OzonProduct>('products'),profiles=view.collection<OzonSeller>('sellers');
  const queue=view.collection<NonNullable<OzonSession['listingQueue']>[number]>('listingQueue');
  const mobile=view.collection<NonNullable<OzonSession['mobileCandidates']>[number]>('mobileCandidates');
  if(!products.count&&!profiles.count)throw Error('EMPTY_RECORDING');
  const budget=createWorkBudget(),naming=createCollectionNaming('Ozon',view.meta.startedAt);
  const registry=createOzonSellerIndex(),targets=new Map<string,OzonAuditTarget>(),pending=new Set<string>();
  const date=moscowDate();let needsRate=false;
  await scanRecording(products,p=>{
    naming.addItem(describeOzon(p));
    if(p.seller)registry.observe(p.seller);
    if((format==='json'||format==='toon'))targets.set(p.sku,ozonAuditTarget(p));
    if(!needsRate)needsRate=needsExportRate(p,date);
  },budget);
  await scanRecording(profiles,s=>{registry.observe(s);naming.addSeller(s);},budget);
  await scanRecording(queue,t=>pending.add(t.sku),budget);
  await scanRecording(mobile,t=>pending.add(t.sku),budget);
  const collection=ozonRecordingCollection(view.meta,[...pending]),rate=needsRate?await readExportRate(date):null;
  const summary=(format==='json'||format==='toon')?createOzonJsonSummary(rate,targets):undefined;
  let index=0;
  await scanRecording(products,p=>{
    if(p.seller)registry.add(p.seller,ozonProductObservation(p,index));
    summary?.add(p);index++;
  },budget);
  index=0;
  await scanRecording(profiles,s=>registry.add(s,ozonProfileObservation(index++)),budget);
  const idFor=(p:OzonProduct,i:number)=>p.seller?registry.idFor(p.seller,ozonProductObservation(p,i)):null;
  let data:Blob,countManifest:JsonExportCountManifest|undefined;
  if(summary){
    const result=await buildJsonCollectionPagesWithManifest({header:summary.finish(collection),
      headerArrays:[{key:'sellers',count:registry.sellers.size,pages:sellerPages(registry.sellers)}],
      pages:products.pages(),count:products.count,project:ozonJsonProject(rate,collection,idFor)},
    {status:view.meta.paused?'paused':view.meta.active?'running':'stopped',scope:view.meta.recordingScope?'market:ozon:'+view.meta.recordingScope:'market:ozon',revision:view.revision},budget,format==='toon'?'toon':'json');
    data=result.blob;countManifest=result.manifest;
  }else{
    const writer=new BlobWriter('text/markdown;charset=utf-8');
    writer.append(ozonMarkdownHead(registry.sellers.size,collection)+'\n\n');
    let first=true,sellerCount=0;
    for(const [id,s] of registry.sellers){
      writer.append((first?'':'\n\n')+ozonMarkdownSeller(id,s));first=false;
      sellerCount++;
      const pause=budget.checkpoint();if(pause)await pause;
    }
    if(first)writer.append('Нет данных');
    writer.append(ozonMarkdownProductsHead(products.count));index=0;
    await scanRecording(products,p=>{writer.append((index?OZON_PRODUCT_SEPARATOR:'')+ozonMarkdownProduct(p,rate,idFor(p,index)));index++;},budget);
    writer.append('\n');data=writer.finish();
    countManifest=verifiedExportCountManifest({expected:products.count,written:index},[{key:'sellers',expected:registry.sellers.size,written:sellerCount}],{
      status:view.meta.paused?'paused':view.meta.active?'running':'stopped',scope:view.meta.recordingScope?'market:ozon:'+view.meta.recordingScope:'market:ozon',revision:view.revision,
    });
  }
  return {data,name:naming.finish(format,ru),...(countManifest?{countManifest}:{})};
}
export async function preparePagedOzonRecording(id:string,format:OzonFormat,ru:boolean){
  const {ozonRepository}=await import('./ozon-repository');
  const view=await ozonRepository.openCollections(id);
  if(!view)throw Error('OZON_STORAGE_EXPORT_CHANGED');
  return exportOzonRecordingPages(view,format,ru);
}
