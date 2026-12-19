import {describe,it,expect} from 'vitest';
import {detectStore,parseTarget,storeFormat} from './stores';
const id='abcdefghijklmnopabcdefghijklmnop';
describe('browser extension storefronts',()=>{
  it.each([
    ['https://chromewebstore.google.com/detail/example/'+id,'chrome',id],
    ['https://chrome.google.com/webstore/detail/'+id,'chrome',id],
    ['https://microsoftedge.microsoft.com/addons/detail/example/'+id,'edge',id],
    ['https://microsoftedge.microsoft.com/addons/en-US/detail/example/'+id,'edge',id],
    ['https://addons.mozilla.org/en-US/firefox/addon/example-addon/','firefox','example-addon'],
    ['https://addons.mozilla.org/firefox/addon/example-addon','firefox','example-addon'],
  ])('recognizes %s without forwarding tracking parameters',(url,store,key)=>{
    const target=detectStore(url+'?utm_source=fixture#fragment');
    expect(target).toMatchObject({store,id:key});
    expect(parseTarget(new URLSearchParams({store,id:key}).toString())).toEqual(target);
    expect(storeFormat(target!.store)).toBe(store==='firefox'?'XPI':'CRX');
  });
  it.each([
    'https://chromewebstore.google.com.example.test/detail/'+id,
    'https://chromewebstore.google.com:444/detail/'+id,
    'https://example@chromewebstore.google.com/detail/'+id,
    'http://chromewebstore.google.com/detail/'+id,
    'https://chromewebstore.google.com/detail/'+id.replace('a','z'),
    'https://addons.mozilla.org/firefox/addon/../',
    'https://addons.mozilla.org/firefox/addon/example/reviews/',
    'https://addons.mozilla.org/firefox/addon/example%2Fother/',
    'https://addons.mozilla.org/android/addon/example/',
    'https://microsoftedge.microsoft.com/addons/category/'+id,
  ])('rejects %s',url=>expect(detectStore(url)).toBeNull());
  it('rejects duplicate and malformed target query values',()=>{
    for(const q of ['store=chrome&id=invalid','store=firefox&id=..','store=edge&id='+id+'&id='+id,'store=chrome&store=edge&id='+id,'store=constructor&id=x'])expect(parseTarget(q)).toBeNull();
  });
});
