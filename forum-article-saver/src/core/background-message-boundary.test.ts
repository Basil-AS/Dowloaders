import {describe,expect,it} from 'vitest';
import {authorizeBackgroundSender,parseBackgroundMessage} from './background-message-boundary';

const root='moz-extension://01234567-89ab-cdef-0123-456789abcdef/';
const page={url:'https://example.test/article',frameId:0,tab:{id:4}};

describe('background runtime message boundary',()=>{
  it('rejects unknown discriminators and malformed privileged payloads',()=>{
    expect(parseBackgroundMessage({type:'fas/not-a-route'})).toBeNull();
    expect(parseBackgroundMessage({type:'fas/work-cancel',tabId:'4',runId:'abc'})).toBeNull();
    expect(parseBackgroundMessage({type:'fas/progress',progress:{done:-1,total:10}})).toBeNull();
    expect(parseBackgroundMessage({type:'fas/fetch',url:'javascript:alert(1)'})).toBeNull();
  });

  it('bounds exchange-rate requests to the same 20-code limit used by the rate service',()=>{
    const codes=(length:number)=>Array.from({length},(_,i)=>'A'+String.fromCharCode(65+Math.floor(i/26))+String.fromCharCode(65+i%26));
    expect(parseBackgroundMessage({type:'fas/exchange-rates',currencies:codes(20)})).not.toBeNull();
    expect(parseBackgroundMessage({type:'fas/exchange-rates',currencies:codes(21)})).toBeNull();
  });

  it('accepts a valid progress event only from a top-level web tab',()=>{
    const message=parseBackgroundMessage({type:'fas/progress',runId:'run-1',progress:{done:2,total:5,current:'Page 2'}})!;
    expect(authorizeBackgroundSender(message,page,root)).toBe(true);
    expect(authorizeBackgroundSender(message,{...page,frameId:3},root)).toBe(false);
    expect(authorizeBackgroundSender(message,{url:'https://example.test/article'},root)).toBe(false);
  });

  it('limits extension-only routes to extension pages',()=>{
    const message=parseBackgroundMessage({type:'fas/work'})!;
    expect(authorizeBackgroundSender(message,{url:root+'popup.html'},root)).toBe(true);
    expect(authorizeBackgroundSender(message,page,root)).toBe(false);
  });

  it('binds per-host gates to the sending tab origin and never persists private history',()=>{
    const gate=parseBackgroundMessage({type:'fas/gate',host:'example.test'})!;
    expect(authorizeBackgroundSender(gate,page,root)).toBe(true);
    expect(authorizeBackgroundSender(parseBackgroundMessage({type:'fas/gate',host:'other.test'})!,page,root)).toBe(false);
    const history=parseBackgroundMessage({type:'fas/history-add',entry:{ts:1,title:'T',url:'https://example.test/a',site:'Site',filename:'a.md',count:1,format:'md'}})!;
    expect(authorizeBackgroundSender(history,page,root)).toBe(true);
    expect(authorizeBackgroundSender(history,{...page,incognito:true},root)).toBe(false);
    expect(authorizeBackgroundSender(history,{...page,tab:{...page.tab,incognito:true}},root)).toBe(false);
  });
});
