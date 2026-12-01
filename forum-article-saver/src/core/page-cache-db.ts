import { PAGE_CACHE_LIMIT, PAGE_MAX_BYTES, pageKey, type PageCache, type PageMeta, type PageSnapshot } from './page-cache';

const request = <T>(r: IDBRequest<T>): Promise<T> => new Promise((resolve,reject) => {
  r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
});
const complete = (tx: IDBTransaction): Promise<void> => new Promise((resolve,reject) => {
  tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Cache transaction failed'));
});
interface StoredMeta extends PageMeta { key: string }
interface StoredPage extends PageSnapshot { key: string }

/** IndexedDB belongs to the extension background, not to the web site's origin. */
export class PersistentPageCache implements PageCache {
  private db?: Promise<IDBDatabase>;
  private open(): Promise<IDBDatabase> {
    if (!this.db) {
      this.db = new Promise((resolve,reject) => {
        const r = indexedDB.open('fas-page-cache',1);
        r.onupgradeneeded = () => {
          const db = r.result;
          db.createObjectStore('pages',{keyPath:'key'});
          db.createObjectStore('meta',{keyPath:'key'}).createIndex('scope','scope');
          db.createObjectStore('usage');
        };
        r.onsuccess = () => {
          const db = r.result;
          db.onversionchange = () => { db.close(); this.db = undefined; };
          resolve(db);
        };
        r.onerror = () => reject(r.error);
        r.onblocked = () => reject(new Error('Cache database blocked'));
      });
      this.db.catch(() => { this.db = undefined; });
    }
    return this.db;
  }
  async list(scope?: string): Promise<PageMeta[]> {
    const db = await this.open();
    const meta = db.transaction('meta','readonly').objectStore('meta');
    return await request<StoredMeta[]>(scope ? meta.index('scope').getAll(scope) : meta.getAll());
  }
  async read(scope:string,page:number): Promise<PageSnapshot|null> {
    const db = await this.open();
    return (await request<StoredPage|undefined>(db.transaction('pages','readonly').objectStore('pages').get(pageKey(scope,page)))) ?? null;
  }
  async write(snapshot:PageSnapshot): Promise<boolean> {
    const bytes = new TextEncoder().encode(snapshot.html).byteLength;
    if (!bytes || bytes > PAGE_MAX_BYTES) return false;
    const db = await this.open();
    const tx = db.transaction(['pages','meta','usage'],'readwrite'), finished = complete(tx);
    // Always consume a possible transaction failure, including quota errors.
    void finished.catch(()=>{});
    const pages = tx.objectStore('pages'), meta = tx.objectStore('meta'), usage = tx.objectStore('usage');
    const key = pageKey(snapshot.scope,snapshot.page);
    const old = await request<StoredMeta|undefined>(meta.get(key));
    const total = (await request<number|undefined>(usage.get('bytes'))) ?? 0;
    if (old && old.fetchedAt > snapshot.fetchedAt) { await finished; return true; }
    const next = total - (old?.bytes ?? 0) + bytes;
    if (next > PAGE_CACHE_LIMIT) { await finished; return false; }
    const {html,...fields} = snapshot;
    const record = {...fields,key,bytes};
    pages.put({...record,html}); meta.put(record); usage.put(next,'bytes');
    await finished;
    return true;
  }
  async clear(scope?:string): Promise<void> {
    const db = await this.open(), tx=db.transaction(['pages','meta','usage'],'readwrite'), finished=complete(tx);
    void finished.catch(()=>{});
    const pages=tx.objectStore('pages'),meta=tx.objectStore('meta'),usage=tx.objectStore('usage');
    if (!scope) { pages.clear();meta.clear();usage.clear(); }
    else {
      const rows=await request<StoredMeta[]>(meta.index('scope').getAll(scope));
      const total=(await request<number|undefined>(usage.get('bytes')))??0;
      for(const row of rows){pages.delete(row.key);meta.delete(row.key);}
      usage.put(Math.max(0,total-rows.reduce((n,r)=>n+r.bytes,0)),'bytes');
    }
    await finished;
  }
}
