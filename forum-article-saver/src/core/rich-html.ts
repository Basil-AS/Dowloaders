import type { TextOpts } from './html';
export const escapeHtml=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const allowed=new Set('p div span section article h1 h2 h3 h4 h5 h6 blockquote pre code ul ol li table thead tbody tfoot tr td th b strong i em s del br hr figure figcaption details summary sup sub'.split(' '));
const drop=new Set('script style iframe object embed form input button textarea select svg noscript template'.split(' '));
export function safeRichHtml(root: Node, o: Partial<TextOpts>, base: URL): string {
  const visit=(n:Node):string=>{
    if(n.nodeType===3)return escapeHtml(n.nodeValue??'');
    if(n.nodeType!==1)return '';
    const el=n as Element,tag=el.tagName.toLowerCase();
    if(drop.has(tag))return '';
    const tex=el.matches('.katex-display,.katex,mjx-container,math,[data-latex],[data-tex]') ? (el.getAttribute('data-latex')??el.getAttribute('data-tex')??el.querySelector('annotation[encoding="application/x-tex"]')?.textContent):null;
    if(tex)return '<code class="math">'+escapeHtml(tex)+'</code>';
    const inner=()=>Array.from(el.childNodes).map(visit).join('');
    const safe=(raw:string)=>{try{const u=new URL(raw,base);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}};
    if(tag==='a'){
      const raw=el.getAttribute('href')??'';
      const isFile=el.hasAttribute('download')||/^(?:sandbox:|\/backend-api\/(?:files\/|estuary\/))/.test(raw);
      const collect=isFile&&o.attachments&&o.collectResource;
      const href=collect?collect(raw,el.getAttribute('download')||el.textContent||'attachment','attachment'):o.links?safe(raw):'';
      return href?'<a'+(collect?' download':'')+' href="'+escapeHtml(href)+'">'+inner()+'</a>':inner();
    }
    if(tag==='img'){
      const alt=el.getAttribute('alt')??'';
      if(o.images==='none')return '';
      const raw=el.getAttribute('data-src')||el.getAttribute('src')||'';
      const src=o.images==='download'&&o.collectResource?o.collectResource(raw,alt,'image'):o.images==='url'?safe(raw):'';
      // Remote images stay links, not automatic network requests when archive is opened.
      return src&&src.startsWith('fas-resource-')?'<img alt="'+escapeHtml(alt)+'" src="'+escapeHtml(src)+'">':src?'<a href="'+escapeHtml(src)+'">[Image: '+escapeHtml(alt||'image')+']</a>':escapeHtml(alt);
    }
    if(!allowed.has(tag))return inner();
    if(tag==='br'||tag==='hr')return '<'+tag+'>';
    return '<'+tag+'>'+inner()+'</'+tag+'>';
  };
  return visit(root);
}
