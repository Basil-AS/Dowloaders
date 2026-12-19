import type {TabPhase} from './messages';
import {conversationProviders} from '../sites/conversation-catalog';

export const supportsExportCancellation=(adapter?:string):boolean=>
  adapter==='4pda'||!!adapter&&Object.hasOwn(conversationProviders,adapter);
export const canCancelExportPhase=(phase:TabPhase):boolean=>
  phase.kind==='run'&&!!phase.runId&&supportsExportCancellation(phase.adapter);

/** Terminal messages may arrive after a replacement, reconciliation or
 * cancellation. They cannot change an already settled run. The same run
 * ID may not be reopened; resume/redo must use a new ID. */
export function acceptsExportPhase(previous:TabPhase|undefined,next:TabPhase):boolean{
  if(!next.runId||!next.adapter)return false;
  if(next.kind==='run')return previous?.runId!==next.runId;
  return previous?.kind==='run'&&previous.runId===next.runId&&previous.adapter===next.adapter;
}
