import { parseInput } from '../../vendor/appgallery-downloader/js/common.js';
import {browserStores,detectBrowserStore,validBrowserId,isBrowserStore,browserStorePage} from './browser-stores';

const isPackage = (s: string) => s.length <= 255 && /^[a-zA-Z]\w*(?:\.[a-zA-Z]\w*)+$/.test(s);
const stores = {
  play: { name: 'Google Play', detect: detectPlay, project: 'google-play' },
  rustore: { name: 'RuStore', detect: detectRustore, project: 'rustore' },
  gallery: { name: 'AppGallery', detect: detectGallery, project: 'appgallery' },
};
export type AndroidStore=keyof typeof stores;
export type Store=AndroidStore|keyof typeof browserStores;
export const storeFormat=(store:Store)=>isBrowserStore(store)?browserStores[store].format:store==='gallery'?'APK':'APK / APKS';
export interface StoreTarget { store: Store; id: string; name: string }

export function detectStore(value: string): StoreTarget | null {
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  for(const store of Object.keys(browserStores) as (keyof typeof browserStores)[]){
    const id=detectBrowserStore(store,url);if(id)return {store,id,name:browserStores[store].name};
  }
  for (const store of Object.keys(stores) as AndroidStore[]) {
    const { detect, name } = stores[store];
    const id = detect(url);
    if (id) return { store, name, id };
  }
  return null;
}

export function parseTarget(query: string): StoreTarget | null {
  const params = new URLSearchParams(query);
  const store = params.get('store'), id = params.get('id');
  if (!id || !store || params.getAll('store').length !== 1 || params.getAll('id').length !== 1) return null;
  if(isBrowserStore(store))return validBrowserId(store,id)?{store,id,name:browserStores[store].name}:null;
  if(store !== 'play' && store !== 'rustore' && store !== 'gallery')return null;
  if (!isPackage(id) &&
      !(store === 'gallery' && /^C\d{1,20}$/.test(id))) return null;
  return { store, id, name: stores[store].name };
}

export function fallbackLink({ store, id }: StoreTarget) {
  if(isBrowserStore(store))return browserStorePage(store,id);
  const url = new URL('https://basil-as.github.io/' + stores[store].project + '-downloader/');
  url.searchParams.set(store === 'gallery' ? 'q' : 'package', id);
  return url.href;
}

export function detectPlay(url: URL): string | null {
  const ids = url.searchParams.getAll('id');
  const id = ids[0] ?? '';
  return url.origin === 'https://play.google.com' && !url.username && !url.password
    && /^\/store\/apps\/details\/?$/.test(url.pathname) && ids.length === 1
    && isPackage(id) ? id : null;
}

export function detectGallery(url: URL): string | null {
  try {
    // Drop tracking parameters, including those on hash-based product links.
    const link = new URL(url);
    const key = link.pathname === '/app/detail' ? 'id' : 'pkgName';
    const values = link.searchParams.getAll(key);
    if (values.length > 1) return null;
    link.search = '';
    if (values[0]) link.searchParams.set(key, values[0]);
    link.hash = link.hash.startsWith('#/') ? link.hash.split('?')[0]! : '';
    const input = parseInput(link.href);
    return input.kind === 'id' || (input.kind === 'package' && isPackage(input.value)) ? input.value : null;
  } catch {
    return null;
  }
}

export function detectRustore(url: URL): string | null {
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !['www.rustore.ru', 'rustore.ru'].includes(url.hostname)) return null;
  const id = /^\/catalog\/app\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  return id && isPackage(id) ? id : null;
}
