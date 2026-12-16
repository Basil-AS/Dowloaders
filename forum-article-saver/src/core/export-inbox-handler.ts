import {waitForRecovery} from './recovery-runtime';
import { browser } from 'wxt/browser';
import { writePrepared } from './export-inbox';
export function installExportInbox(){
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    if(!raw||typeof raw!=='object')return;
    const m=raw as {type?:string;filename?:unknown;data?:unknown};
    if(m.type!=='fas/prepare-file')return;
    // Internal extension UI or top-level injected script only. Private tabs
    // must not write export contents into the normal profile's persistent DB.
    const own=sender.url?.startsWith(browser.runtime.getURL('/'));
    const page=sender.tab?.id!=null&&sender.frameId===0&&/^https?:\/\//i.test(sender.url??'');
    if((!own&&!page)||sender.tab?.incognito){reply({error:'INBOX_PRIVATE'});return;}
    void waitForRecovery().then(()=>writePrepared(m.filename,m.data)).then(meta=>reply({meta}),()=>reply({error:'INBOX_UNAVAILABLE'}));
    return true;
  });
}
