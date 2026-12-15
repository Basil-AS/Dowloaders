export type BrowserStore='chrome'|'firefox'|'edge';
export const browserStores={
  chrome:{name:'Chrome Web Store',format:'CRX'},
  firefox:{name:'Firefox Add-ons',format:'XPI'},
  edge:{name:'Edge Add-ons',format:'CRX'},
} as const;
export const isBrowserStore=(value:string):value is BrowserStore=>Object.hasOwn(browserStores,value);
export function validBrowserId(store:BrowserStore,id:string){
  return store==='firefox'?id.length<=150&&/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id):/^[a-p]{32}$/.test(id);
}
export function detectBrowserStore(store:BrowserStore,url:URL):string|null{
  if(url.protocol!=='https:'||url.port||url.username||url.password)return null;
  let id:string|undefined;
  if(store==='chrome'){
    if(url.hostname==='chromewebstore.google.com')id=/^\/detail\/(?:[^/]+\/)?([a-p]{32})\/?$/.exec(url.pathname)?.[1];
    if(url.hostname==='chrome.google.com')id=/^\/webstore\/detail\/(?:[^/]+\/)?([a-p]{32})\/?$/.exec(url.pathname)?.[1];
  }else if(store==='edge'&&url.hostname==='microsoftedge.microsoft.com'){
    id=/^\/addons\/(?:[a-zA-Z-]+\/)?detail\/(?:[^/]+\/)?([a-p]{32})\/?$/.exec(url.pathname)?.[1];
  }else if(store==='firefox'&&url.hostname==='addons.mozilla.org'){
    id=/^\/(?:[a-zA-Z-]+\/)?firefox\/addon\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  }
  return id&&validBrowserId(store,id)?id:null;
}
export function browserStorePage(store:BrowserStore,id:string){
  if(!validBrowserId(store,id))throw Error('INVALID_EXTENSION_ID');
  return store==='chrome'?'https://chromewebstore.google.com/detail/'+id:
    store==='edge'?'https://microsoftedge.microsoft.com/addons/detail/'+id:
    'https://addons.mozilla.org/firefox/addon/'+encodeURIComponent(id)+'/';
}
