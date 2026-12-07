import { browser } from 'wxt/browser';
import { WATCH_PREFIX, type Watch } from './price-watch';

export async function listWatches(): Promise<Watch[]> {
  const local = browser.storage.local;
  const keys = typeof local.getKeys === 'function'
    ? (await local.getKeys()).filter(k=>k.startsWith(WATCH_PREFIX))
    : Object.keys(await local.get(null)).filter(k=>k.startsWith(WATCH_PREFIX));
  return Object.values(await local.get(keys)) as Watch[];
}
