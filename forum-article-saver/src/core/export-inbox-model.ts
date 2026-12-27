export const INBOX_MAX_FILE=32*1024*1024,INBOX_MAX_BYTES=96*1024*1024,INBOX_MAX_ITEMS=12;
export interface ExportMeta{id:string;filename:string;at:number;size:number;mime:string;copyable:boolean}
export interface ExportFile extends ExportMeta{blob:Blob}
export interface PreparedExportRequest { type: 'fas/prepare-file'; filename: string; data: ArrayBuffer }
export interface ExportInboxSender { url?: string; frameId?: number; incognito?: boolean; tab?: { id?: number; incognito?: boolean } }
/** Runtime check for the untrusted file transfer crossing into the extension inbox. */
export function parsePreparedExportRequest(raw: unknown): PreparedExportRequest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  const filename = exportName(m.filename);
  if (m.type !== 'fas/prepare-file' || !filename || !(m.data instanceof ArrayBuffer) ||
      m.data.byteLength < 1 || m.data.byteLength > INBOX_MAX_FILE) return null;
  return { type: 'fas/prepare-file', filename, data: m.data };
}
export function authorizeExportInboxSender(sender: ExportInboxSender, extensionRoot: string): boolean {
  if (sender.incognito === true || sender.tab?.incognito === true) return false;
  if (sender.url?.startsWith(extensionRoot)) return true;
  return sender.frameId === 0 && Number.isSafeInteger(sender.tab?.id) && /^https?:\/\//i.test(sender.url ?? '');
}
const allowed=/\.(?:txt|md|json|html|csv|zip|toon|apk|apks|crx|xpi)$/i;
export function exportName(raw:unknown):string|null{
  if(typeof raw!=='string')return null;
  const name=raw.replace(/[\x00-\x1f\x7f/\\]/g,'_').trim();
  return name.length>0&&name.length<=240&&allowed.test(name)?name:null;
}
export function exportMime(name:string):string{
  // Never render exported HTML or install extension/app packages in a privileged
  // extension document if a browser ignores download=; treat as opaque binary.
  return /\.zip$/i.test(name)?'application/zip':/\.json$/i.test(name)?'application/json':/\.toon$/i.test(name)?'text/toon;charset=utf-8':/\.csv$/i.test(name)?'text/csv;charset=utf-8':/\.(?:html|apk|apks|crx|xpi)$/i.test(name)?'application/octet-stream':'text/plain;charset=utf-8';
}
export function inboxHasRoom(rows:readonly Pick<ExportMeta,'size'>[],bytes:number){
  return Number.isSafeInteger(bytes)&&bytes>0&&bytes<=INBOX_MAX_FILE&&rows.length<INBOX_MAX_ITEMS&&rows.reduce((n,r)=>n+r.size,0)+bytes<=INBOX_MAX_BYTES;
}
