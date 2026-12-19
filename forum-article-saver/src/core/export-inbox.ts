import { INBOX_MAX_FILE,inboxHasRoom,exportName,exportMime,type ExportFile,type ExportMeta } from './export-inbox-model';
const request=<T>(r:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const complete=(t:IDBTransaction)=>new Promise<void>((resolve,reject)=>{t.oncomplete=()=>resolve();t.onabort=t.onerror=()=>reject(t.error??Error('INBOX_STORAGE'));});
let db:Promise<IDBDatabase>|undefined;
const CHANGE_CHANNEL='fas-prepared-change-v1';
function notifyPreparedChanges(){
  try{const channel=new BroadcastChannel(CHANGE_CHANNEL);channel.postMessage('changed');channel.close();}catch{/* Focus and explicit refresh remain available. */}
}
export function subscribePreparedChanges(listener:()=>void):()=>void{
  try{const channel=new BroadcastChannel(CHANGE_CHANNEL);channel.onmessage=event=>{if(event.data==='changed')listener();};return()=>channel.close();}
  catch{return()=>{};}
}
function open(){
  return db??=new Promise<IDBDatabase>((resolve,reject)=>{
    const r=indexedDB.open('fas-export-inbox',1);
    r.onupgradeneeded=()=>{r.result.createObjectStore('files',{keyPath:'id'});r.result.createObjectStore('meta',{keyPath:'id'});};
    r.onsuccess=()=>{const d=r.result;d.onversionchange=()=>{d.close();db=undefined;};resolve(d);};
    r.onerror=()=>{db=undefined;reject(r.error);};
    r.onblocked=()=>{db=undefined;reject(Error('INBOX_STORAGE'));};
  });
}
export async function listPrepared():Promise<ExportMeta[]>{
  const d=await open();
  return (await request<ExportMeta[]>(d.transaction('meta','readonly').objectStore('meta').getAll())).sort((a,b)=>b.at-a.at);
}
export async function readPrepared(id:string):Promise<ExportFile|null>{
  const d=await open();return await request<ExportFile|undefined>(d.transaction('files','readonly').objectStore('files').get(id))??null;
}
export async function writePrepared(filename:unknown,data:unknown):Promise<ExportMeta>{
  const name=exportName(filename);
  if(!name||!(data instanceof ArrayBuffer)||data.byteLength<1||data.byteLength>INBOX_MAX_FILE)throw Error('INBOX_SIZE');
  const d=await open(),tx=d.transaction(['meta','files'],'readwrite'),finished=complete(tx);
  void finished.catch(()=>{});
  const metas=tx.objectStore('meta'),rows=await request<ExportMeta[]>(metas.getAll());
  if(!inboxHasRoom(rows,data.byteLength)){await finished;throw Error('INBOX_FULL');}
  const mime=exportMime(name),meta:ExportMeta={id:crypto.randomUUID(),filename:name,at:Date.now(),size:data.byteLength,mime,copyable:!/\.zip$/i.test(name)&&data.byteLength<=2*1024*1024};
  metas.put(meta);tx.objectStore('files').put({...meta,blob:new Blob([data],{type:mime})});
  await finished;notifyPreparedChanges();return meta;
}
export async function deletePrepared(id:string){
  const d=await open(),tx=d.transaction(['meta','files'],'readwrite'),finished=complete(tx);
  tx.objectStore('meta').delete(id);tx.objectStore('files').delete(id);await finished;notifyPreparedChanges();
}
