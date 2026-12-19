import { sleep } from '../core/http';
import type { Ctx, Item, ProgressFn } from '../core/types';

export function checkChat(ctx:Ctx) {
  ctx.signal?.throwIfAborted();
  const here=ctx.doc.defaultView?.location;
  if(here?.protocol==='https:' && (here.origin!==ctx.url.origin || here.pathname!==ctx.url.pathname))
    throw Error('Conversation changed during export');
}

// Merge overlapping virtual windows by stable message ID. Equal prompts at
// different positions are valid messages. Never globally deduplicate by text.
export function transcript() {
  const rows:Item[]=[];
  const byId=new Map<string,Item>();
  let disconnected=false,serial=0,allKeyed=true;
  const anonymous=(m:Item)=>m.id.startsWith('dom-');
  function refresh(old:Item,next:Item){
    if(old.role!==next.role||!next.text.startsWith(old.text)&&!old.text.startsWith(next.text)){
      // An edited/regenerated row is not a proven stable snapshot. Prefer
      // the most recently observed text and report uncertain completeness.
      disconnected=true;Object.assign(old,next);
    }else if(next.text.length>old.text.length)Object.assign(old,next);
  }
  function mergeKeyed(window:Item[],up:boolean){
    // Stable-ID windows can fill holes inside the captured history, not
    // merely extend its ends. Insert relative to known neighboring IDs.
    const positions=new Map(rows.map((row,i)=>[row.id,i]));
    const seen=new Set<string>(),pending:Item[]=[];
    const insertions=new Map<number,Item[]>();
    let last=-1,conflict=false;
    const insert=(at:number)=>{
      if(!pending.length)return;
      const batch=insertions.get(at)??[];
      for(const row of pending)batch.push(row);
      insertions.set(at,batch);pending.length=0;
    };
    for(const row of window){
      if(seen.has(row.id)){
        disconnected=true;
        const old=byId.get(row.id);if(old)refresh(old,row);
        continue;
      }
      seen.add(row.id);
      const old=byId.get(row.id),position=positions.get(row.id);
      if(old&&position!==undefined){
        refresh(old,row);
        if(position<=last){conflict=true;disconnected=true;continue;}
        // Old rows between these two anchors and new rows may interleave
        // in an unknowable order. Preserve all rows and warn.
        if(position>last+1&&pending.length)disconnected=true;
        insert(position);last=position;
      }else{
        const next={...row};byId.set(next.id,next);pending.push(next);
      }
    }
    if(last<0){
      if(rows.length&&pending.length)disconnected=true;
      insert(up?0:rows.length);
    }else{
      if((conflict||last<rows.length-1)&&pending.length)disconnected=true;
      insert(last+1);
    }
    if(!insertions.size)return;
    const merged:Item[]=[];
    for(let i=0;i<=rows.length;i++){
      for(const row of insertions.get(i)??[])merged.push(row);
      if(i<rows.length)merged.push(rows[i]!);
    }
    rows.length=0;for(const row of merged)rows.push(row);
  }
  function merge(window:Item[],up:boolean) {
    if(!window.length)return;
    if(allKeyed&&window.every(m=>!anonymous(m))){mergeKeyed(window,up);return;}
    allKeyed=false;
    const same=(a:Item,b:Item)=>anonymous(a)&&anonymous(b)
      ? a.role===b.role && a.text===b.text : a.id===b.id;
    let overlap=0;
    if(window.some(anonymous)){
      for(let n=Math.min(rows.length,window.length);n>0;n--){
        const offset=up?0:rows.length-n, start=up?window.length-n:0;
        if(same(rows[offset]!,window[start]!) && window.slice(start,start+n).every((m,i)=>same(rows[offset+i]!,m))){
          overlap=n;break;
        }
      }
    }
    const before=rows.length;
    let anchored=!!overlap;
    const fresh:Item[]=[];
    for(const [i,row] of window.entries()){
      if(anonymous(row) && (up?i>=window.length-overlap:i<overlap))continue;
      const old=anonymous(row)?undefined:byId.get(row.id);
      if(old){anchored=true;refresh(old,row);continue;}
      const next=anonymous(row)?{...row,id:'dom-'+(++serial)}:{...row};
      if(!anonymous(row))byId.set(next.id,next);
      fresh.push(next);
    }
    if(before&&!anchored&&fresh.length)disconnected=true;
    if(up)rows.unshift(...fresh);else rows.push(...fresh);
  }
  return {merge,rows,get disconnected(){return disconnected;}};
}

export async function sweepChat(ctx:Ctx, selector:string, read:()=>Item[], progress:ProgressFn, ru:boolean,accept?:(el:Element)=>boolean){
  const {doc,signal}=ctx;
  checkChat(ctx);
  let initial=read();
  for(let i=0;!initial.length&&i<10;i++){await sleep(250,signal);checkChat(ctx);initial=read();}
  const scrollable=(el:HTMLElement|null)=>!!el&&el.clientHeight>0&&el.scrollHeight>el.clientHeight+4;
  const message=Array.from(doc.querySelectorAll<HTMLElement>(selector)).find(el=>accept?accept(el):!el.closest('aside,nav,[hidden],[aria-hidden="true"],[inert]'));
  let root:HTMLElement|null=null;
  for(let el=message?.parentElement;el;el=el.parentElement){
    if(scrollable(el)&&(el.matches('[data-swipable-detail-body],[data-scroll-root],[data-autoscroll-container],infinite-scroller,[data-app-action-timeline-scroll],.ds-virtual-list,.ds-scroll-area')||
      /auto|scroll/.test(doc.defaultView?.getComputedStyle(el).overflowY??''))){root=el;break;}
  }
  if(!root&&message&&scrollable(doc.scrollingElement as HTMLElement|null))root=doc.scrollingElement as HTMLElement;
  if(!root){
    const history=transcript();history.merge(initial,false);
    return {items:history.rows.map((row,i,all)=>({...row,parentId:all[i-1]?.id})),partial:history.disconnected};
  }
  const scroller=root,saved=scroller.scrollTop;
  const reversed=doc.defaultView?.getComputedStyle(root).flexDirection==='column-reverse';
  const bounds=()=>{const span=Math.max(0,scroller.scrollHeight-scroller.clientHeight);return reversed?[-span,0] as const:[0,span] as const;};
  const deadline=Date.now()+240000;
  let partial=false, steps=0;
  const history=transcript();
  history.merge(initial,false);
  // A non-virtual page can keep thousands of nodes mounted. Reparse only
  // after a mutation rather than cloning the entire thread on every step.
  let dirty=false;
  const observer=new MutationObserver(()=>{dirty=true;});
  observer.observe(scroller,{subtree:true,childList:true,characterData:true,attributes:true,
    attributeFilter:['data-message-id','data-index','data-virtual-list-item-key','hidden','aria-hidden','src']});
  let populated=true;
  // Start at the current window. Walk upwards in overlapping steps, then
  // revisit the original anchor and cover the tail. Wait for lazy page loads.
  async function walk(up:boolean){
    let stable=0,stalls=0;
    while(++steps<=1600 && Date.now()<deadline){
      checkChat(ctx);
      const oldHeight=scroller.scrollHeight, oldTop=scroller.scrollTop;
      const edge=bounds()[up?0:1];
      const atEdge=Math.abs(oldTop-edge)<=3;
      const step=Math.max(1,scroller.clientHeight*.65);
      scroller.scrollTop=up?Math.max(edge,oldTop-step):Math.min(edge,oldTop+step);
      await sleep(atEdge?400:140,signal);
      checkChat(ctx);
      const before=history.rows.length;
      if(dirty||atEdge||oldHeight!==scroller.scrollHeight){
        dirty=false;
        const rows=read();
        populated=rows.length>0;
        history.merge(rows,up);
      }
      const changed=before!==history.rows.length||oldHeight!==scroller.scrollHeight;
      progress({done:history.rows.length,total:0,current:(ru?'Найдено сообщений: ':'Messages found: ')+history.rows.length});
      if(atEdge&&!changed&&populated&&Math.abs(scroller.scrollTop-bounds()[up?0:1])<=3){
        const pending=scroller.querySelector('[aria-busy="true"],[role="progressbar"]');
        if(++stable>=(pending?25:6))return;
      }else stable=0;
      if(!atEdge&&!changed&&Math.abs(scroller.scrollTop-oldTop)<1){
        if(++stalls>=6)break;
      }else stalls=0;
    }
    partial=true;
  }
  const span=scroller.scrollHeight;
  const restore=()=>{scroller.scrollTop=saved+(reversed?0:scroller.scrollHeight-span);};
  try{
    await walk(true);
    restore();
    await sleep(250,signal);
    checkChat(ctx);
    await walk(false);
  }finally{observer.disconnect();restore();}
  const items=history.rows.map((row,i,all)=>({...row,parentId:all[i-1]?.id}));
  return {items,partial:partial||history.disconnected};
}
