import {defaultWatchMinutes,type Watch,type WatchMinutes,type PricePoint} from './price-watch';

export const PRICE_HISTORY_DB='fas-price-history-v4';
export type WatchMetadata=Omit<Watch,'points'>;
type Head={id:string;meta:WatchMetadata;count:number};
type Ref={seq:number;at:number};
type Order={id:string;nextSequence:number;refs:Ref[]};
type Observation={id:string;seq:number;point:PricePoint};
type Config={version:1;minutes:WatchMinutes};
type Legacy={items:Watch[];minutes:unknown};
const CONFIG='current',MAX_POINTS=180;
const request=<T>(r:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??Error('PRICE_STORAGE_REQUEST'));
});
async function transact<T>(db:IDBDatabase,stores:string[],mode:IDBTransactionMode,run:(tx:IDBTransaction)=>Promise<T>):Promise<T>{
  const tx=db.transaction(stores,mode);
  const completed=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error('PRICE_STORAGE_ABORT'));});
  try{const result=await run(tx);await completed;return result;}
  catch(e){try{tx.abort();}catch{}await completed.catch(()=>{});throw e;}
}
const all=['config','heads','orders','points'];
const scope=(id:string)=>IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]);
const requireWatch=(w:Watch)=>{
  if(!w||typeof w.id!=='string'||!w.id||typeof w.url!=='string'||typeof w.title!=='string'||!Array.isArray(w.points)||
    w.points.some(p=>!p||!Number.isFinite(p.at)))throw Error('PRICE_STORAGE_INVALID_LEGACY');
};
const matches=(a:WatchMetadata,b:WatchMetadata)=>a.id===b.id&&a.url===b.url&&a.instanceId===b.instanceId;
function insert(tx:IDBTransaction,w:Watch){
  requireWatch(w);
  const {points,...meta}=w;
  const refs=points.map((point,seq)=>({seq,at:point.at}));
  tx.objectStore('heads').add({id:w.id,meta,count:points.length} satisfies Head);
  tx.objectStore('orders').add({id:w.id,nextSequence:points.length,refs} satisfies Order);
  for(const [seq,point] of points.entries())tx.objectStore('points').add({id:w.id,seq,point} satisfies Observation);
}
function restore(head:Head,order:Order|undefined,rows:Observation[]):Watch{
  if(!order||order.refs.length!==head.count||rows.length!==head.count)throw Error('PRICE_STORAGE_COUNT');
  const map=new Map(rows.map(row=>[row.seq,row.point]));
  const points=order.refs.map(ref=>{
    const point=map.get(ref.seq);
    if(!point||point.at!==ref.at)throw Error('PRICE_STORAGE_ORDER');
    map.delete(ref.seq);return point;
  });
  if(map.size)throw Error('PRICE_STORAGE_COUNT');
  return {...head.meta,points};
}
/** Separate schedule metadata from observation payloads. One atomic import
 * preserves legacy ordering and all retained points, including duplicate times.
 * The background is the sole writer; readers never consume legacy backups
 * after the migration marker commits. */
export class PriceHistoryStore{
  private opening?:Promise<IDBDatabase>;
  private preparing?:Promise<IDBDatabase>;
  constructor(private legacy:()=>Promise<Legacy>,private name=PRICE_HISTORY_DB){}
  private open(){
    if(!this.opening)this.opening=new Promise<IDBDatabase>((resolve,reject)=>{
      const r=indexedDB.open(this.name,1);
      r.onupgradeneeded=()=>{
        r.result.createObjectStore('config');
        const heads=r.result.createObjectStore('heads',{keyPath:'id'});
        heads.createIndex('next','meta.next');
        r.result.createObjectStore('orders',{keyPath:'id'});
        r.result.createObjectStore('points',{keyPath:['id','seq']});
      };
      r.onsuccess=()=>{
        const db=r.result;
        const reset=()=>{db.close();this.opening=undefined;this.preparing=undefined;};
        db.onversionchange=reset;db.onclose=reset;resolve(db);
      };
      r.onerror=()=>{this.opening=undefined;reject(r.error??Error('PRICE_STORAGE_OPEN'));};
    });
    return this.opening;
  }
  async close(){(await this.opening)?.close();this.opening=undefined;this.preparing=undefined;}
  private ready(){
    if(!this.preparing)this.preparing=this.open().then(async db=>{
      const current=await transact(db,['config'],'readonly',tx=>request<Config|undefined>(tx.objectStore('config').get(CONFIG)));
      if(current){if(current.version!==1)throw Error('PRICE_STORAGE_VERSION');return db;}
      const legacy=await this.legacy();
      await transact(db,all,'readwrite',async tx=>{
        const cfg=tx.objectStore('config');
        if(await request(cfg.get(CONFIG)))return;
        for(const watch of legacy.items)insert(tx,watch);
        // Verify the exact reconstructed observations before publication.
        for(const watch of legacy.items){
          const head=await request<Head>(tx.objectStore('heads').get(watch.id));
          const order=await request<Order>(tx.objectStore('orders').get(watch.id));
          const rows=await request<Observation[]>(tx.objectStore('points').getAll(scope(watch.id)));
          const {points,...meta}=watch;
          if(JSON.stringify(restore(head,order,rows))!==JSON.stringify({...meta,points}))throw Error('PRICE_STORAGE_MIGRATION_VERIFY');
        }
        cfg.add({version:1,minutes:defaultWatchMinutes(legacy.minutes)} satisfies Config,CONFIG);
      });
      return db;
    }).catch(e=>{this.preparing=undefined;throw e;});
    return this.preparing;
  }
  async minutes():Promise<WatchMinutes>{
    return transact(await this.ready(),['config'],'readonly',async tx=>{
      const cfg=await request<Config>(tx.objectStore('config').get(CONFIG));return cfg.minutes;
    });
  }
  async getMetadata(id:string):Promise<WatchMetadata|undefined>{
    return transact(await this.ready(),['heads'],'readonly',async tx=>(await request<Head|undefined>(tx.objectStore('heads').get(id)))?.meta);
  }
  async listMetadata():Promise<WatchMetadata[]>{
    return transact(await this.ready(),['heads'],'readonly',async tx=>(await request<Head[]>(tx.objectStore('heads').getAll())).map(h=>h.meta));
  }
  async dueMetadata(at:number,limit:number,eligible:(w:WatchMetadata)=>boolean):Promise<WatchMetadata[]>{
    return transact(await this.ready(),['heads'],'readonly',tx=>new Promise((resolve,reject)=>{
      const result:WatchMetadata[]=[];
      const r=tx.objectStore('heads').index('next').openCursor(IDBKeyRange.upperBound(at));
      r.onerror=()=>reject(r.error??Error('PRICE_STORAGE_CURSOR'));
      r.onsuccess=()=>{
        const cursor=r.result;
        if(!cursor||result.length>=limit){resolve(result);return;}
        const w=(cursor.value as Head).meta;
        try{if(eligible(w))result.push(w);}catch(e){reject(e);return;}
        if(result.length>=limit)resolve(result);else cursor.continue();
      };
    }));
  }
  async get(id:string):Promise<Watch|undefined>{
    return transact(await this.ready(),['heads','orders','points'],'readonly',async tx=>{
      const head=await request<Head|undefined>(tx.objectStore('heads').get(id));if(!head)return undefined;
      const [order,rows]=await Promise.all([request<Order|undefined>(tx.objectStore('orders').get(id)),request<Observation[]>(tx.objectStore('points').getAll(scope(id)))]);
      return restore(head,order,rows);
    });
  }
  async list():Promise<Watch[]>{
    return transact(await this.ready(),['heads','orders','points'],'readonly',async tx=>{
      const [heads,orders,rows]=await Promise.all([request<Head[]>(tx.objectStore('heads').getAll()),request<Order[]>(tx.objectStore('orders').getAll()),request<Observation[]>(tx.objectStore('points').getAll())]);
      const byId=new Map<string,Observation[]>(),orderMap=new Map(orders.map(o=>[o.id,o]));
      for(const row of rows){const group=byId.get(row.id)??[];group.push(row);byId.set(row.id,group);}
      return heads.map(head=>restore(head,orderMap.get(head.id),byId.get(head.id)??[]));
    });
  }
  async add(w:Watch){
    await transact(await this.ready(),all,'readwrite',async tx=>{insert(tx,w);});
  }
  private async update(tx:IDBTransaction,meta:WatchMetadata){
    const store=tx.objectStore('heads'),head=await request<Head|undefined>(store.get(meta.id));
    if(!head||!matches(head.meta,meta))throw Error('NO_WATCH');
    store.put({...head,meta});
  }
  async updateMetadata(items:readonly WatchMetadata[],minutes?:WatchMinutes){
    await transact(await this.ready(),minutes===undefined?['heads']:['heads','config'],'readwrite',async tx=>{
      for(const meta of items)await this.update(tx,meta);
      if(minutes!==undefined)tx.objectStore('config').put({version:1,minutes} satisfies Config,CONFIG);
    });
  }
  async append(meta:WatchMetadata,point:PricePoint):Promise<{count:number;writes:number;removed:number}>{
    if(!Number.isFinite(point.at))throw Error('PRICE_STORAGE_INVALID_POINT');
    return transact(await this.ready(),['heads','orders','points'],'readwrite',async tx=>{
      const heads=tx.objectStore('heads'),orders=tx.objectStore('orders'),points=tx.objectStore('points');
      const [head,order]=await Promise.all([request<Head|undefined>(heads.get(meta.id)),request<Order|undefined>(orders.get(meta.id))]);
      if(!head||!matches(head.meta,meta))throw Error('NO_WATCH');
      if(!order||order.refs.length!==head.count||!Number.isSafeInteger(order.nextSequence)||order.nextSequence<0||order.nextSequence===Number.MAX_SAFE_INTEGER)throw Error('PRICE_STORAGE_ORDER');
      const ref={seq:order.nextSequence,at:point.at};
      const refs=[...order.refs,ref].sort((a,b)=>a.at-b.at),retained=refs.slice(-MAX_POINTS),evicted=refs.slice(0,Math.max(0,refs.length-MAX_POINTS));
      let removed=0;
      for(const old of evicted)if(old.seq!==ref.seq){points.delete([meta.id,old.seq]);removed++;}
      const writes=retained.some(r=>r.seq===ref.seq)?1:0;
      if(writes)points.add({id:meta.id,seq:ref.seq,point} satisfies Observation);
      heads.put({...head,meta,count:retained.length} satisfies Head);
      orders.put({id:meta.id,nextSequence:order.nextSequence+1,refs:retained} satisfies Order);
      return {count:retained.length,writes,removed};
    });
  }
  async remove(id:string){
    await transact(await this.ready(),['heads','orders','points'],'readwrite',async tx=>{
      tx.objectStore('heads').delete(id);tx.objectStore('orders').delete(id);tx.objectStore('points').delete(scope(id));
    });
  }
}
