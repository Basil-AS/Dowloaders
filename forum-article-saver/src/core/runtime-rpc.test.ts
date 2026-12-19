import { describe, expect, it } from 'vitest';
import { authorizeRuntimeMessage, CAPABILITY_REGISTRY, parseRuntimeMessage } from './runtime-rpc';

describe('shared runtime RPC capability registry', () => {
  it('registers every current boundary with a declared sender and storage scope', () => {
    expect(Object.keys(CAPABILITY_REGISTRY).sort()).toEqual(['aliSession','background','content','exportInbox','fastListing','ozonSession','pageCache','priceWatch','uaeSession','wbSession'].sort());
    for (const capability of Object.values(CAPABILITY_REGISTRY)) {
      expect(capability.sender.length).toBeGreaterThan(0);
      expect(capability.persistence).toMatch(/^local|none/);
      expect(capability.parse).toEqual(expect.any(Function));
      expect(capability.authorize).toEqual(expect.any(Function));
    }
  });
  it('routes payload validation to the owning domain schema', () => {
    expect(parseRuntimeMessage('pageCache', { type: 'fas/page-cache-read', scope: 'https://4pda.to|1|20', page: 0 })).not.toBeNull();
    expect(parseRuntimeMessage('pageCache', { type: 'fas/page-cache-read', scope: 'https://4pda.to|1|20', page: -1 })).toBeNull();
    expect(parseRuntimeMessage('priceWatch', { type: 'price-watch', action: 'unexpected' })).toBeNull();
    expect(parseRuntimeMessage('content', { type: 'fas/unregistered' })).toBeNull();
    expect(parseRuntimeMessage('ozonSession', { type: 'fas/ozon-stop', sessionId: '' })).toBeNull();
  });
  it('enforces capability sender classes and same-site page origins', () => {
    const root='moz-extension://id/', extension={id:'id',url:root+'popup.html'}, page={url:'https://aliexpress.ru/item/100000.html',frameId:0,tab:{id:4}};
    const cache=parseRuntimeMessage('pageCache',{type:'fas/page-cache-read',scope:'https://4pda.to|1|20',page:0})!;
    expect(authorizeRuntimeMessage('pageCache',cache,{...page,url:'https://4pda.to/forum/index.php?showtopic=1'},root,'id')).toBe(true);
    expect(authorizeRuntimeMessage('pageCache',cache,{...page,url:'https://example.org/'},root,'id')).toBe(false);
    const ali=parseRuntimeMessage('aliSession',{type:'fas/ali-observed',sessionId:'s',capture:{kind:'product',pageKey:'https://aliexpress.ru/item/100000.html',products:[],sellers:[]}})!;
    expect(authorizeRuntimeMessage('aliSession',ali,page,root,'id')).toBe(true);
    expect(authorizeRuntimeMessage('aliSession',ali,{...page,frameId:1},root,'id')).toBe(false);
    const control=parseRuntimeMessage('ozonSession',{type:'fas/ozon-start'})!;
    expect(authorizeRuntimeMessage('ozonSession',control,extension,root,'id')).toBe(true);
    expect(authorizeRuntimeMessage('ozonSession',control,page,root,'id')).toBe(false);
  });
  it('rejects private-context messages before they can write persistent state',()=>{
    const root='moz-extension://id/',privatePage={url:'https://aliexpress.ru/item/100000.html',frameId:0,tab:{id:4,incognito:true}},privateUi={id:'id',url:root+'popup.html',incognito:true};
    const ali=parseRuntimeMessage('aliSession',{type:'fas/ali-observed',sessionId:'s',capture:{kind:'product',pageKey:'https://aliexpress.ru/item/100000.html',products:[],sellers:[]}})!;
    const phase=parseRuntimeMessage('background',{type:'fas/progress',progress:{done:1,total:1}})!;
    const cache=parseRuntimeMessage('pageCache',{type:'fas/page-cache-read',scope:'https://4pda.to|1|20',page:0})!;
    expect(authorizeRuntimeMessage('aliSession',ali,privatePage,root,'id')).toBe(false);
    expect(authorizeRuntimeMessage('background',phase,privatePage,root,'id')).toBe(false);
    expect(authorizeRuntimeMessage('pageCache',cache,{...privatePage,url:'https://4pda.to/forum/index.php?showtopic=1'},root,'id')).toBe(false);
    expect(authorizeRuntimeMessage('background',parseRuntimeMessage('background',{type:'fas/work'})!,privateUi,root,'id')).toBe(false);
  });
});
