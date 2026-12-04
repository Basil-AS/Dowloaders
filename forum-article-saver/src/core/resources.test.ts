import { describe,expect,it } from 'vitest';
import { Window } from 'happy-dom';
import { resourceRegistry,resolveResources } from './resources';
import { safeRichHtml } from './rich-html';
import type { ParsedDoc } from './types';

const base=new URL('https://example.com/article');
const bytes=(text:string)=>new TextEncoder().encode(text);
function parsed(body:string):ParsedDoc {
  return {id:'x',site:'example.com',kind:'article',title:'x',url:base.href,meta:[],body,items:[],totalItems:null,warnings:[]};
}

describe('attachment archive safety',()=>{
  it('stores benign generic attachments with a non-active extension',async()=>{
    const registry=resourceRegistry(base);
    const ref=registry.collect('/download','report.html','attachment');
    const result=await resolveResources(parsed(ref),registry,base,async()=>new Response(bytes('opaque attachment'),{headers:{'content-type':'application/octet-stream'}}),true);
    expect(result.entries.map(entry=>entry.name)).toEqual(['resources/1-report.bin']);
    expect(result.doc.body).toBe('resources/1-report.bin');
  });

  it.each([
    ['HTML',bytes('<!doctype html><script>alert(1)</script>')],
    ['UTF-16 SVG',new Uint8Array([0xff,0xfe,...Array.from(bytes('<svg onload="alert(1)">')).flatMap(byte=>[byte,0])])],
    ['JavaScript',bytes('const stolen = document.cookie;')],
    ['executable',new Uint8Array([0x4d,0x5a,0x90,0x00])],
  ])('rejects generic %s content signatures',async(_label,payload)=>{
    const registry=resourceRegistry(base);
    const ref=registry.collect('/download','payload.html','attachment');
    const result=await resolveResources(parsed(ref),registry,base,async()=>new Response(payload,{headers:{'content-type':'application/octet-stream'}}),true);
    expect(result.entries).toEqual([]);
    expect(result.doc.resources?.[0]?.status).toBe('unavailable');
  });

  it.each([
    ['HTML disguised as PDF', bytes('<!doctype html><script>evil()</script>'), 'application/pdf'],
    ['executable disguised as ZIP', new Uint8Array([0x4d,0x5a,0x90,0x00]), 'application/zip'],
    ['JavaScript disguised as JSON', bytes('const tracking = document.cookie;'), 'application/json'],
    ['SVG disguised as PDF', new Uint8Array([0xff,0xfe,...Array.from(bytes('<svg onload="bad()">')).flatMap(byte=>[byte,0])]), 'application/pdf'],
  ])('rejects suspicious %s even with an allowed MIME type', async (_label, payload, mime) => {
    const registry = resourceRegistry(base);
    const ref = registry.collect('/download', 'dangerous.txt', 'attachment');
    const result = await resolveResources(parsed(ref), registry, base,
      async () => new Response(payload, { headers: { 'content-type': mime } }), true);
    expect(result.entries).toEqual([]);
    expect(result.doc.resources?.[0]?.status).toBe('unavailable');
  });

  it('keeps code samples as inert .txt when the server explicitly serves text/plain', async () => {
    const registry = resourceRegistry(base);
    const ref = registry.collect('/download', 'example.js', 'attachment');
    const result = await resolveResources(parsed(ref), registry, base,
      async () => new Response(bytes('const answer = 42;'), { headers: { 'content-type': 'text/plain' } }), true);
    expect(result.entries.map(entry => entry.name)).toEqual(['resources/1-example.txt']);
  });

  it('keeps generated attachment links download-only',()=>{
    const document=new Window().document as unknown as Document;
    document.body.innerHTML='<a download="report.html" href="/download">Report</a><a href="https://example.net/">Reference</a>';
    const html=safeRichHtml(document.body,{attachments:true,links:true,collectResource:()=> 'fas-resource-1'},base);
    expect(html).toContain('<a download href="fas-resource-1">Report</a>');
    expect(html).toContain('<a href="https://example.net/">Reference</a>');
  });
});
