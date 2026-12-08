// Background-only registry: monitoring helper tabs never enter recording queues.
const tabs=new Set<number>();
export const isPriceHelperTab=(id:number)=>tabs.has(id);
export const markPriceHelper=(id:number)=>tabs.add(id);
export const forgetPriceHelper=(id:number)=>tabs.delete(id);
