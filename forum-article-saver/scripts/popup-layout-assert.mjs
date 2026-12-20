import assert from 'node:assert/strict';

/** Assert rendered CSS, not just class names or source declarations. */
export async function assertPopupSurface(page, panelSelector){
  await page.locator(panelSelector).waitFor();
  const result=await page.evaluate(selector=>{
    const popup=document.querySelector('.popup');
    const panel=document.querySelector(selector);
    if(!popup||!panel)return {issues:['missing popup or panel']};
    const issues=[];
    const width=document.documentElement.clientWidth;
    const elements=[popup,document.querySelector('.popup > .head'),panel,
      ...popup.querySelectorAll('.head .icon-btn,.btn,.seg,.field,.popup > .recent,.popup > .active-work')].filter(Boolean);
    for(const el of new Set(elements)){
      const rect=el.getBoundingClientRect();
      if(!rect.width||!rect.height)continue;
      const style=getComputedStyle(el);
      const label=el.getAttribute('aria-label')||el.className||el.tagName;
      if(el===popup&&(parseFloat(style.borderTopLeftRadius)<8||parseFloat(style.borderBottomRightRadius)<8))issues.push(label+' lost outer corners');
      if(rect.left< -1||rect.right>width+1)issues.push(label+' outside viewport');
    }
    for(const el of [...popup.children]){
      if(getComputedStyle(el).flexShrink!=='0')issues.push('popup section shrinks');
    }
    if(popup.scrollWidth>popup.clientWidth+1)issues.push('horizontal popup overflow');
    // Essential fields must be stacked, and both secondary actions use the
    // actual rendered buttons (not the AI wrapper).
    if(panel.matches('.article-export')){
      for(const row of panel.querySelectorAll('.mode-row,.format-row')){
        const label=row.firstElementChild, control=row.querySelector('select,.seg');
        if(!label||!control)continue;
        const a=label.getBoundingClientRect(),b=control.getBoundingClientRect(),r=row.getBoundingClientRect();
        if(!b.width||!b.height)continue;
        if(b.top<a.bottom-1||Math.abs(b.left-r.left)>1||Math.abs(b.width-r.width)>1)issues.push('Essential field not stacked/full width');
      }
      const seg=panel.querySelector('.format-row .seg');
      if(seg&&getComputedStyle(seg).borderTopWidth!=='0px')issues.push('legacy format outer border');
      const selected=seg?.querySelector('label:has(input:checked)');
      if(selected&&(getComputedStyle(selected).boxShadow!=='none'||parseFloat(getComputedStyle(selected).borderTopLeftRadius)<3))issues.push('legacy selected format skin');
      const copy=panel.querySelector('.copy-action'),ai=panel.querySelector('.analysis-prompt-control > .analysis-prompt');
      if(copy&&ai){
        for(const button of [copy,ai])if(getComputedStyle(button).borderTopWidth!=='0px')issues.push('legacy secondary action border');
        const a=copy.getBoundingClientRect(),b=ai.getBoundingClientRect();
        if(Math.abs(a.width-b.width)>2||Math.abs(a.top-b.top)>2)issues.push('unequal secondary actions');
      }
      if(document.documentElement.dataset.mobile!=='true'){
        const shell=popup.getBoundingClientRect();
        for(const el of popup.querySelectorAll(':scope > .head,:scope > .foot')){
          const r=el.getBoundingClientRect();
          if(r.width&&(Math.abs(r.left-shell.left)>1||Math.abs(r.right-shell.right)>1))issues.push('header/footer does not span popup');
        }
      }
    }
    const style=getComputedStyle(panel);
    if(style.backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(popup).backgroundColor==='rgba(0, 0, 0, 0)')issues.push('panel has no opaque parent surface');
    return {issues};
  },panelSelector);
  assert.deepEqual(result.issues,[],panelSelector+' uses compact surfaces without overflow');
  await assertRenderedPopupCorners(page);
}

/** Pixel-level regression: computed border-radius alone does not prove that
 * the corners are actually clear. Inspect a transparent-background capture
 * of the installed extension document, not a mock of the native toolbar UI.
 * Decode PNG inside Chromium via canvas (no new package dependency). */
export async function assertRenderedPopupCorners(page){
  if(await page.evaluate(()=>document.documentElement.dataset.mobile==='true'))return;
  const root=page.locator('.popup');
  await root.waitFor({state:'visible'});
  const styles=await page.evaluate(()=>{
    const elements=[document.documentElement,document.body,document.querySelector('#app')];
    return elements.map(el=>getComputedStyle(el).backgroundColor);
  });
  assert.deepEqual(styles,Array(3).fill('rgba(0, 0, 0, 0)'),'The document behind the desktop popup must be transparent');
  const png=await root.screenshot({omitBackground:true,scale:'css',animations:'disabled'});
  const pixels=await page.evaluate(async encoded=>{
    const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    const canvas=document.createElement('canvas');
    canvas.width=bitmap.width;canvas.height=bitmap.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0);
    const w=bitmap.width,h=bitmap.height;
    const alpha=(x,y)=>ctx.getImageData(x,y,1,1).data[3];
    const corners=[[1,1],[w-2,1],[1,h-2],[w-2,h-2]].map(([x,y])=>alpha(x,y));
    const edges=[[Math.floor(w/2),2],[Math.floor(w/2),h-3],[2,Math.floor(h/2)],[Math.floor(w/2),Math.floor(h/2)]].map(([x,y])=>alpha(x,y));
    bitmap.close();
    return {w,h,corners,edges};
  },png.toString('base64'));
  assert.ok(pixels.w>=100&&pixels.h>=40,'Unexpected popup capture size: '+JSON.stringify(pixels));
  assert.ok(pixels.corners.every(a=>a<=8),'Rounded corners must be visibly unpainted: '+JSON.stringify(pixels));
  assert.ok(pixels.edges.every(a=>a>=250),'Popup surface must remain opaque: '+JSON.stringify(pixels));
}
