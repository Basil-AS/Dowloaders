import type {RecordingCollection} from './recording-store';
import {fastJsonHeader,fastProject,fastMarkdownHeader,fastMarkdownRow,type FastSessionHeader,type FastRow} from './fast-listing';
import {buildJsonCollectionPagesWithManifest,BlobWriter,verifiedExportCountManifest,type JsonExportCountManifest} from './json-collection';
import {listingCollectionFilename,type ExportItem} from './collection-filename';
import {createWorkBudget} from './cooperative-work';
import {plainTextFromMarkdown} from './plain-text';

/** No complete raw collection or complete serialized string is needed.
 * Filename samples come from the same verified pages as the exported rows.
 * The final file is returned only after the revision-fenced iterator succeeds. */
export async function exportFastCollection(view:RecordingCollection<FastSessionHeader,FastRow>,format:'json'|'md'|'txt'|'toon',ru:boolean,shop:string){
  const {meta,count}=view,project=fastProject(meta.market);
  let first:ExportItem|undefined;
  const titles:string[]=[];
  async function* pages(){
    for await(const page of view.pages()){
      for(const row of page){
        const title=('title' in row.product?row.product.title:row.product.name)??row.key;
        first??={id:row.key,title};
        if(titles.length<2&&title&&!titles.includes(title))titles.push(title);
      }
      yield page;
    }
  }
  let data:Blob,manifest:JsonExportCountManifest|undefined;
  if((format==='json'||format==='toon')){
    const result=await buildJsonCollectionPagesWithManifest({header:fastJsonHeader(meta,count,shop),count,pages:pages(),project},{
      status:meta.active?(meta.paused?'paused':'running'):'stopped',scope:`${meta.market}:listing:${meta.scopeHash}`,revision:view.revision,
    },undefined,format);
    data=result.blob;manifest=result.manifest;
  }
  else{
    const writer=new BlobWriter(format==='txt'?'text/plain;charset=utf-8':'text/markdown;charset=utf-8'),budget=createWorkBudget();
    const header=fastMarkdownHeader(meta,count,ru,shop);
    writer.append(format==='txt'?plainTextFromMarkdown(header):header);
    let seen=0;
    for await(const page of pages())for(const row of page){
      if(seen>=count)throw Error('JSON_COLLECTION_COUNT');
      const markdown=fastMarkdownRow(project(row));
      writer.append(format==='txt'?plainTextFromMarkdown(markdown)+'\n':markdown);seen++;
      if(seen<count){const pause=budget.checkpoint();if(pause)await pause;}
    }
    if(seen!==count)throw Error('JSON_COLLECTION_COUNT');
    data=writer.finish();
    manifest=verifiedExportCountManifest({expected:count,written:seen},[],{
      status:meta.active?(meta.paused?'paused':'running'):'stopped',scope:`${meta.market}:listing:${meta.scopeHash}`,revision:view.revision,
    });
  }
  return {data,name:listingCollectionFilename(shop,count,first,titles,meta.startedAt,format,ru),...(manifest?{manifest}:{})};
}
