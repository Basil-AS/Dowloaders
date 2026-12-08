/** Background-only transient work registry. Each operation has its own token. */
export interface MarketplaceWork {
  site: 'Ozon' | 'AliExpress' | 'Wildberries';
  tabId: number;
  kind: 'product' | 'store' | 'listing';
  item: string;
  title?: string;
  position?: number;
}
const current = new Map<number, MarketplaceWork>();
let sequence = 0;
export function beginWork(work: MarketplaceWork): () => void {
  const id = ++sequence;
  current.set(id,work);
  return () => { current.delete(id); };
}
export function listWork() {
  return [...current.entries()].map(([id,work])=>({...work,id}));
}
export async function withWork<T>(work: MarketplaceWork, task:()=>Promise<T>):Promise<T> {
  const finish=beginWork(work);
  try {return await task();}
  finally {finish();}
}
