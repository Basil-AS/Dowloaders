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
      if(parseFloat(style.borderTopLeftRadius)<8||parseFloat(style.borderBottomRightRadius)<8)issues.push(label+' lost rounded corners');
      if(rect.left< -1||rect.right>width+1)issues.push(label+' outside viewport');
    }
    for(const el of [...popup.children]){
      if(getComputedStyle(el).flexShrink!=='0')issues.push('popup section shrinks');
    }
    if(popup.scrollWidth>popup.clientWidth+1)issues.push('horizontal popup overflow');
    const style=getComputedStyle(panel);
    if(style.backgroundColor==='rgba(0, 0, 0, 0)'||parseFloat(style.borderTopWidth)<1)issues.push('panel has no surface');
    return {issues};
  },panelSelector);
  assert.deepEqual(result.issues,[],panelSelector+' uses shared rounded surfaces without overflow');
}
