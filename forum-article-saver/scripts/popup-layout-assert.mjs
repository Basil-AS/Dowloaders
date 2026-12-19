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
