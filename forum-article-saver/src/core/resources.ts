import type { ResourceCollector, ResourceRef, ParsedDoc } from './types';
import { sanitize } from './filename';

const MAX_FILE = 32 * 1024 * 1024;
const MAX_TOTAL = 96 * 1024 * 1024;
const MAX_COUNT = 200;
const extensions: Record<string,string> = {
  'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','image/avif':'avif',
  'application/pdf':'pdf','text/plain':'txt','text/csv':'csv','application/zip':'zip','application/json':'json',
};
export interface ArchiveEntry { name: string; data: Uint8Array }
export function resourceRegistry(base: URL) {
  const sources = new Map<string,{ ref: ResourceRef; source: string }>();
  const byUrl = new Map<string,string>();
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16))).map(x=>x.toString(16).padStart(2,'0')).join('');
  const collect: ResourceCollector = (raw, name, kind) => {
    let source: URL;
    try { source = new URL(raw, base); } catch { return ''; }
    if (!['https:', 'http:', 'blob:', 'data:'].includes(source.protocol) || source.username || source.password) return '';
    if (source.protocol === 'http:' && source.origin !== base.origin) return '';
    if (source.protocol === 'data:' && !/^data:image\/(?:png|jpeg|gif|webp|avif);/i.test(raw)) return '';
    if (source.protocol === 'blob:' && source.origin !== base.origin) return '';
    const key = source.href;
    const existing = byUrl.get(key);
    if (existing) return existing;
    if (sources.size >= MAX_COUNT) return source.protocol === 'https:' || source.protocol === 'http:' ? source.href : '';
    const id = 'fas-resource-' + nonce + '-' + (sources.size + 1);
    // Signed query strings, data URLs and blob URLs are only kept in memory.
    const safeUrl = ['https:','http:'].includes(source.protocol) ? source.origin + source.pathname : '';
    const ref: ResourceRef = { id, kind, name: (sanitize(name || (kind === 'image' ? 'image' : 'attachment')) || kind).slice(0,100), url: safeUrl };
    sources.set(id,{ref,source:key}); byUrl.set(key,id);
    return id;
  };
  return { collect, sources };
}

function substitute(doc: ParsedDoc, replacements: Map<string,string>): ParsedDoc {
  const replace = (s: string) => s.replace(/fas-resource-[a-f0-9-]+-\d+/gi, id => replacements.get(id) ?? id);
  return {...doc, body:replace(doc.body), ...(doc.bodyHtml !== undefined && {bodyHtml:replace(doc.bodyHtml)}),
    items:doc.items.map(i=>({...i,text:replace(i.text),...(i.html !== undefined && {html:replace(i.html)})}))};
}

async function boundedRead(res: Response, max: number): Promise<Uint8Array> {
  const size = Number(res.headers.get('content-length'));
  if (size > max) throw new Error('size limit');
  if (!res.body) throw new Error('empty body');
  const r = res.body.getReader(), chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const {done,value} = await r.read();
      if (done) break;
      length += value.length;
      if (length > max) throw new Error('size limit');
      chunks.push(value);
    }
  } finally { await r.cancel().catch(()=>{}); r.releaseLock(); }
  if (!length) throw new Error('empty body');
  const data = new Uint8Array(length); let off=0;
  for (const c of chunks) {data.set(c,off);off+=c.length;}
  return data;
}
export async function resolveResources(doc: ParsedDoc, registry: ReturnType<typeof resourceRegistry>, base: URL, fetcher: typeof fetch, download: boolean) {
  const entries: ArchiveEntry[] = [], refs: ResourceRef[] = [], replacements = new Map<string,string>();
  const used = [doc.body,doc.bodyHtml??'',...doc.items.flatMap(i=>[i.text,i.html??''])].join('\n');
  const hashes = new Map<string,string>();
  let total=0, failed=0;
  for (const {ref,source} of registry.sources.values()) {
    if (!used.includes(ref.id)) continue;
    const fallback = ref.url || 'unavailable-resource';
    if (!download) {refs.push({...ref,status:ref.url?'reference':'unavailable'});replacements.set(ref.id,fallback);continue;}
    const ctl = new AbortController(); const timer=setTimeout(()=>ctl.abort(),15000);
    try {
      const u = new URL(source);
      const res = await fetcher(source,{credentials:u.origin===base.origin?'same-origin':'omit',referrerPolicy:'no-referrer',redirect:'error',signal:ctl.signal});
      if (!res.ok) throw new Error('HTTP '+res.status);
      const mime=(res.headers.get('content-type')??'').split(';')[0]!.toLowerCase();
      // Prevent HTML/login responses, active SVG, and script downloads from being rendered as media.
      if (/html|javascript|svg/i.test(mime) || (ref.kind==='image' && !/^image\/(?:png|jpeg|webp|gif|avif)$/.test(mime))) throw new Error('unexpected content type');
      const data=await boundedRead(res,Math.min(MAX_FILE,MAX_TOTAL-total));
      const digest=crypto.subtle ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(data)))).map(b=>b.toString(16).padStart(2,'0')).join('') : source;
      let path=hashes.get(digest);
      if (!path) {
        const ext=extensions[mime] ?? (ref.kind==='attachment' ? ref.name.match(/\.([a-z0-9]{1,8})$/i)?.[1] : undefined) ?? 'bin';
        const stem=ref.name.replace(/\.[a-z0-9]{1,8}$/i,'');
        path='resources/'+(entries.length+1)+'-'+stem+'.'+ext;
        entries.push({name:path,data});hashes.set(digest,path);total+=data.length;
      }
      refs.push({...ref,status:'saved',path});replacements.set(ref.id,path);
    } catch {failed++;refs.push({...ref,status:'unavailable'});replacements.set(ref.id,fallback);}
    finally {clearTimeout(timer);}
  }
  const out=substitute(doc,replacements);
  if (refs.length) out.resources=refs;
  if (failed) out.warnings=[...out.warnings,'Resources unavailable: '+failed+' (permissions, expired URL, type or size limit)'];
  return {doc:out,entries};
}

/** Bounded ZIP32 STORE writer, UTF-8 filenames, CRC32; shared by every adapter. */
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export function crc32(data: Uint8Array): number {
  let c=0xffffffff;for(const b of data)c=crcTable[(c^b)&255]!^(c>>>8);return (c^0xffffffff)>>>0;
}
export function archiveZip(files: ArchiveEntry[]): Blob {
  const chunks: BlobPart[]=[], central: BlobPart[]=[];
  let offset=0,cdSize=0;
  const encode=new TextEncoder();
  for(const file of files) {
    const name=encode.encode(file.name), crc=crc32(file.data), size=file.data.length;
    if(name.length>65535 || size>0xffffffff || offset>0xffffffff || files.length>65535) throw new Error('ZIP limit');
    const local=new Uint8Array(30), l=new DataView(local.buffer);
    l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);
    l.setUint32(14,crc,true);l.setUint32(18,size,true);l.setUint32(22,size,true);l.setUint16(26,name.length,true);
    const cd=new Uint8Array(46),d=new DataView(cd.buffer);
    d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(14,33,true);
    d.setUint32(16,crc,true);d.setUint32(20,size,true);d.setUint32(24,size,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);
    chunks.push(local,name,new Uint8Array(file.data));central.push(cd,name);offset+=local.length+name.length+size;cdSize+=cd.length+name.length;
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cdSize,true);e.setUint32(16,offset,true);
  return new Blob([...chunks,...central,end],{type:'application/zip'});
}
