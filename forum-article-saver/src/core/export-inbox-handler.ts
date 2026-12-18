import {waitForRecovery} from './recovery-runtime';
import { browser } from 'wxt/browser';
import { writePrepared } from './export-inbox';
import { authorizeRuntimeMessage, parseRuntimeMessage } from './runtime-rpc';
export function installExportInbox(){
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    const m=parseRuntimeMessage('exportInbox',raw);
    if(!m)return;
    // Internal extension UI or top-level injected script only. Private tabs
    // must not write export contents into the normal profile's persistent DB.
    if(!authorizeRuntimeMessage('exportInbox',m,sender,browser.runtime.getURL('/'),browser.runtime.id)){reply({error:'INBOX_PRIVATE'});return;}
    void waitForRecovery().then(()=>writePrepared(m.filename,m.data)).then(meta=>reply({meta}),()=>reply({error:'INBOX_UNAVAILABLE'}));
    return true;
  });
}
