import {waitForRecovery} from './recovery-runtime';
import { browser } from 'wxt/browser';
import { writePrepared } from './export-inbox';
import { authorizeExportInboxSender, parsePreparedExportRequest } from './export-inbox-model';
export function installExportInbox(){
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    const m=parsePreparedExportRequest(raw);
    if(!m)return;
    // Internal extension UI or top-level injected script only. Private tabs
    // must not write export contents into the normal profile's persistent DB.
    if(!authorizeExportInboxSender(sender,browser.runtime.getURL('/'))){reply({error:'INBOX_PRIVATE'});return;}
    void waitForRecovery().then(()=>writePrepared(m.filename,m.data)).then(meta=>reply({meta}),()=>reply({error:'INBOX_UNAVAILABLE'}));
    return true;
  });
}
