import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, launch, openPopup, optionsUrl, SITES, waitForValue } from './harness.mjs';
import {assertPopupSurface} from './popup-layout-assert.mjs';

// Check clickable rectangles and text without brittle full-image baselines.
// The separate popup surface assertion checks actual transparent corner pixels.
async function checkControls(page, selector, description) {
  const errors = await page.locator(selector).evaluateAll(controls => {
    const issues = [];
    if (!controls.length) return ['missing controls'];
    const boxes = [];
    for (const control of controls) {
      if (!control.getClientRects().length || getComputedStyle(control).visibility === 'hidden') continue;
      const box = control.getBoundingClientRect();
      const name = control.innerText.trim() || control.getAttribute('aria-label') || control.id;
      if (!box.width || !box.height || box.left < -1 || box.right > document.documentElement.clientWidth + 1) {
        issues.push(`${name} outside viewport (${box.left}, ${box.right})`);
      }
      if (!control.matches('input, textarea') && control.scrollWidth > control.clientWidth + 1) issues.push(`${name} has clipped content`);
      for (const other of boxes) {
        if (Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left) > 1 &&
            Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top) > 1) {
          issues.push(`${other.name} overlaps ${name}`);
        }
      }
      boxes.push({ name, box });
    }
    if (!boxes.length) issues.push('no visible controls');
    return issues;
  });
  assert.deepEqual(errors, [], description);
}

async function checkFocus(page, selector) {
  const controls = page.locator(selector);
  await controls.first().focus();
  await page.keyboard.press('Tab');
  assert.ok(await controls.nth(1).evaluate(el => el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineWidth) >= 1), `Visible keyboard focus on ${selector}`);
}

// Validate the real prepared-file tab sequence, including the new utility
// links, search and format filter. Do not skip intermediate controls.
async function checkPreparedFocus(page) {
  await page.bringToFront();
  await page.locator('.prepared-item a[download]').waitFor();
  await page.locator('.prepared-item .actions button.btn').first().waitFor();
  const controls=page.locator('.utility-nav a, .utility-nav button, .prepared-heading button, .prepared-filters input, .prepared-filters select, .prepared-item .actions a, .prepared-item .actions button, footer a');
  const count=await controls.count();
  assert.ok(count>=9,'All prepared-file navigation, filters and actions must be present');
  await controls.first().focus();
  for(let i=1;i<count;i++){
    await page.keyboard.press('Tab');
    const focused=await controls.nth(i).evaluate(el=>({focused:document.activeElement===el,visible:el.matches(':focus-visible'),outline:getComputedStyle(el).outlineStyle,width:parseFloat(getComputedStyle(el).outlineWidth)}));
    assert.ok(focused.focused&&focused.visible&&focused.outline!=='none'&&focused.width>=1,'Prepared file keyboard focus step '+i+': '+JSON.stringify(focused));
  }
}

async function checkPreferences(page, lang, theme) {
  await page.waitForFunction(expected => document.documentElement.lang === expected, lang);
  const colors = await page.evaluate(() => {
    const style = getComputedStyle(document.querySelector('.popup')??document.body);
    const brightness = rgb => rgb.match(/\d+/g).slice(0, 3).map(Number).reduce((a, b) => a + b) / 3;
    return { bg: brightness(style.backgroundColor), fg: brightness(style.color) };
  });
  assert.ok(theme === 'dark' ? colors.bg < colors.fg : colors.bg > colors.fg, `${page.url()} ${theme}, ${JSON.stringify(colors)}`);
}

async function run(theme, locale) {
  const ctx = await launch({ colorScheme: theme, locale });
  try {
    const lang = locale.split('-')[0];
    const { pop } = await openPopup(ctx, SITES.habr.url);
    const installedVersion=await pop.evaluate(()=>chrome.runtime.getManifest().version);
    const versionMark=pop.locator('.version-mark');
    assert.equal(await versionMark.innerText(),installedVersion,'Popup displays the complete manifest version');
    assert.equal(await versionMark.getAttribute('aria-label'),`${lang==='ru'?'Версия':'Version'} ${installedVersion}`,'Version is localized for assistive technology');
    const options = await ctx.newPage();
    await options.goto(optionsUrl+'#content');
    await options.locator('#o-lang').waitFor();
    await options.goto(optionsUrl+'#appearance');
    const workspacePosition = await options.evaluate(() => {
      const header = document.querySelector('.opt-head')?.getBoundingClientRect();
      const sidebar = document.querySelector('.sidebar')?.getBoundingClientRect();
      return header && sidebar ? {headerBottom:header.bottom, sidebarTop:sidebar.top, viewportWidth:document.documentElement.clientWidth} : null;
    });
    if (workspacePosition && workspacePosition.viewportWidth > 900) {
      assert.ok(workspacePosition.sidebarTop <= workspacePosition.headerBottom + 40,
        `Desktop workspace navigation starts directly below its header: ${JSON.stringify(workspacePosition)}`);
    }
    const swatches=options.locator('.palette-swatch');
    await swatches.first().waitFor();
    const paletteLabels=await swatches.evaluateAll(items=>items.map(item=>item.getAttribute('aria-label')));
    assert.deepEqual(paletteLabels,lang==='ru'?['Шалфей','Графит','Сланец','Лаванда','Песок']:['Sage','Graphite','Slate','Lavender','Sand'],'All five palettes are available and localized');
    const paletteText=await options.locator('.palette-name').evaluateAll(nodes=>nodes.map(node=>({text:node.textContent?.trim(),width:node.clientWidth,scrollWidth:node.scrollWidth})));
    assert.ok(paletteText.every(item=>item.width>=50&&item.scrollWidth<=item.width),`Palette labels fit their controls: ${JSON.stringify(paletteText)}`);
    const paletteColors=[];
    for(let index=0;index<paletteLabels.length;index++){
      const previousColor=await options.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
      await swatches.nth(index).click();
      await options.waitForFunction(expected=>document.querySelectorAll('.palette-swatch')[expected]?.getAttribute('aria-pressed')==='true',index);
      await options.waitForFunction(previous=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()!==previous||
        [...document.querySelectorAll('.palette-swatch')].some((item,index)=>item.getAttribute('aria-pressed')==='true'&&index===0),previousColor);
      paletteColors.push(await options.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()));
    }
    assert.equal(new Set(paletteColors).size,5,'Each palette updates the visible accent color');
    // Figma Appearance: full-width stacked theme and palette, 28px swatches,
    // a selected check without an extra border, and available custom-color field.
    await options.setViewportSize({width:1024,height:760});
    const appearance=await options.evaluate(()=>{
      const theme=document.querySelector('.appearance-theme'),label=theme.querySelector('label'),select=theme.querySelector('#o-theme');
      const picker=document.querySelector('.palette-picker'),row=picker.querySelector('.palette-swatch'),color=row.querySelector('.palette-color');
      const selected=picker.querySelector('.palette-swatch[aria-pressed="true"]');
      const b=el=>el.getBoundingClientRect();
      return {stacked:b(select).top>=b(label).bottom,themeWidth:b(theme).width,selectWidth:b(select).width,pickerWidth:b(picker).width,rowWidth:b(row).width,
        colorWidth:b(color).width,selectedBorder:getComputedStyle(selected).borderTopWidth,custom:!!document.querySelector('#o-custom-accent')};
    });
    assert.ok(appearance.stacked&&Math.abs(appearance.themeWidth-appearance.selectWidth)<=2);
    assert.ok(Math.abs(appearance.pickerWidth-appearance.rowWidth)<=2);
    assert.equal(appearance.colorWidth,28);assert.equal(appearance.selectedBorder,'0px');assert.equal(appearance.custom,true);
    if(process.env.FAS_LAYOUT_SHOTS){fs.mkdirSync(process.env.FAS_LAYOUT_SHOTS,{recursive:true});await options.screenshot({path:path.join(process.env.FAS_LAYOUT_SHOTS,`workspace-appearance-${theme}-${locale}.png`),fullPage:true});}

    await options.goto(optionsUrl+'#integrations');
    const integrationRows=options.locator('.integration-group .integration');
    await integrationRows.first().waitFor();
    assert.equal(await options.locator('.integration-group').count(),5,'Integration catalog is grouped by provider domain');
    assert.equal(await integrationRows.count(),37,'Integration catalog lists the complete Figma provider inventory');
    const workspaceIcons=await options.locator('.sidebar .workspace-tabs a > svg').evaluateAll(nodes=>nodes.map(node=>({
      className:node.getAttribute('class')??'',viewBox:node.getAttribute('viewBox'),
      strokeWidth:node.getAttribute('stroke-width'),strokeLinecap:node.getAttribute('stroke-linecap'),
    })));
    assert.equal(workspaceIcons.length,11,'Primary workspace navigation matches the 11 Figma destinations; download and advanced settings routes stay nested');
    assert.equal(workspaceIcons.length,await options.locator('.sidebar .workspace-tabs a').count(),'Every workspace route has one functional icon');
    assert.ok(workspaceIcons.every(icon=>icon.className.includes('lucide')&&icon.viewBox==='0 0 24 24'&&icon.strokeWidth==='1.6'&&icon.strokeLinecap==='round'),
      'Workspace controls use the shared Lucide line-icon style: '+JSON.stringify(workspaceIcons.filter(icon=>!icon.className.includes('lucide')||icon.viewBox!=='0 0 24 24'||icon.strokeWidth!=='1.6'||icon.strokeLinecap!=='round')));
    if(process.env.FAS_LAYOUT_SHOTS){
      fs.mkdirSync(process.env.FAS_LAYOUT_SHOTS,{recursive:true});
      await options.screenshot({path:path.join(process.env.FAS_LAYOUT_SHOTS,`workspace-integrations-${theme}-${locale}.png`),fullPage:true});
    }
    const faviconImages=options.locator('.integration .provider-favicon');
    for(let index=0;index<await faviconImages.count();index++){
      const icon=faviconImages.nth(index);
      await icon.scrollIntoViewIfNeeded();
      await icon.evaluate(image=>image.decode());
    }
    const faviconState=await faviconImages.evaluateAll(images=>images.map(image=>({loaded:image.complete&&image.naturalWidth>0,src:image.currentSrc,alt:image.alt})));
    const extensionBase=options.url().replace(/\/options\.html(?:[?#].*)?$/,'');
    assert.ok(faviconState.every(image=>image.loaded&&image.alt===''&&image.src.startsWith(extensionBase+'/favicons/')),'Provider favicons load locally without external requests: '+JSON.stringify(faviconState.filter(image=>!image.loaded||image.alt!==''||!image.src.startsWith(extensionBase+'/favicons/'))));
    await checkFocus(options,'.integration');
    const integrationSearch=options.getByRole('searchbox',{name:lang==='ru'?'Поиск интеграций':'Search integrations'});
    await integrationSearch.fill('citilink');
    assert.equal(await integrationRows.count(),1,'Integration search filters provider rows by name');
    assert.equal(await integrationRows.first().getByText('Ситилинк',{exact:true}).count(),1,'Localized provider label remains visible after filtering');
    for (const [provider,expectedGroup] of [['ggsel',lang==='ru'?'Магазины · Россия':'Stores · Russia'],['plati',lang==='ru'?'Магазины · Россия':'Stores · Russia'],['noon',lang==='ru'?'Магазины · UAE':'Stores · UAE']]) {
      await integrationSearch.fill(provider);
      assert.equal(await integrationRows.count(),1,`${provider} resolves to one integration`);
      assert.equal(await integrationRows.first().evaluate(row=>row.closest('.integration-group')?.getAttribute('aria-label')),expectedGroup,`${provider} is classified under the correct region`);
    }
    await integrationSearch.fill('');
    const filename = 'Очень-длинное-название-статьи-с-подробным-описанием-и-безопасным-именем-файла-'.repeat(2) + '.md';
    await options.evaluate(name => new Promise((resolve, reject) => {
      const open = indexedDB.open('fas-export-inbox');
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => {
        if(!open.result.objectStoreNames.contains('files'))open.result.createObjectStore('files',{keyPath:'id'});
        if(!open.result.objectStoreNames.contains('meta'))open.result.createObjectStore('meta',{keyPath:'id'});
      };
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(['files', 'meta'], 'readwrite');
        const blob = new Blob(['Article'], { type: 'text/plain' });
        const meta = { id: 'layout-fixture', filename: name, at: Date.now(), size: blob.size, mime: blob.type, copyable: true };
        tx.objectStore('meta').put(meta);
        tx.objectStore('files').put({ ...meta, blob });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    }), filename);
    await options.goto(optionsUrl+'#files');
    const preparedRows=options.locator('.prepared-summary-row');
    await preparedRows.first().waitFor();
    assert.equal(await preparedRows.count(),1,'Workspace Files reads the persisted prepared-file metadata');
    assert.equal(await preparedRows.first().getByText(filename,{exact:true}).count(),1,'Workspace Files shows the real stored filename');
    const fileSearch=options.getByRole('searchbox',{name:lang==='ru'?'Поиск файлов':'Search files'});
    await fileSearch.fill('md');
    assert.equal(await preparedRows.count(),1,'Workspace Files search also matches the actual file format');
    await fileSearch.fill('does-not-exist');
    await options.getByText(lang==='ru'?'Файлы не найдены':'No matching files').waitFor();
    await fileSearch.fill('');
    await options.getByRole('link',{name:lang==='ru'?'Открыть папку':'Open folder'}).waitFor();
    if(process.env.FAS_LAYOUT_SHOTS){fs.mkdirSync(process.env.FAS_LAYOUT_SHOTS,{recursive:true});await options.screenshot({path:path.join(process.env.FAS_LAYOUT_SHOTS,`workspace-files-${theme}-${locale}.png`)});}
    await options.getByRole('link',{name:lang==='ru'?'Загрузить пакет по ссылке':'Download package by URL'}).click();
    await options.locator('#downloads').waitFor();
    await options.locator('input[type="url"],input[type="text"]').first().waitFor();
    await options.goto(optionsUrl+'#content');
    const settingsTabs=options.locator('.settings-subnav-group');
    assert.equal(await settingsTabs.count(),4,'Settings use the four Figma subnavigation groups');
    assert.equal(await options.locator('.settings-category').count(),4,'Four compact settings category links');
    assert.equal(await options.locator('.settings-category[aria-current="page"]').count(),1);
    await options.locator('.settings-category[href="#network"]').click();
    await options.locator('#o-concurrency').waitFor();
    assert.equal(await options.locator('.settings-routes a').count(),2);
    await options.locator('.settings-routes a[href="#ozon"]').click();
    await options.locator('#o-ozon-queueLimit').waitFor();
    await options.locator('.settings-category[href="#github"]').click();
    await options.locator('#github').waitFor();
    assert.equal(await options.locator('.settings-routes a').count(),5);
    for(const width of [1024,1440,1920,320]){
      await options.setViewportSize({width,height:760});
      await options.goto(optionsUrl+'#network');
      await options.locator('#o-delayMs').waitFor();
      const boxes=await options.evaluate(()=>{
        const rect=el=>el.getBoundingClientRect();
        const section=document.querySelector('#network'),first=document.querySelector('#o-concurrency'),second=document.querySelector('#o-delayMs');
        const b=rect(section),a=rect(first),d=rect(second),nav=rect(document.querySelector('.settings-subnav'));
        return {width:b.width,navWidth:nav.width,controlRight:a.right,sectionRight:b.right,controlWidth:a.width,secondWidth:d.width,viewport:document.documentElement.clientWidth,version:document.querySelector('.version-mark')?.textContent};
      });
      assert.ok(boxes.width<=778&&boxes.navWidth<=416&&boxes.controlRight<=boxes.sectionRight+1&&boxes.controlRight<=boxes.viewport+1&&boxes.controlWidth>70&&boxes.secondWidth>70,JSON.stringify(boxes));
      assert.equal(boxes.version,installedVersion);
      if(process.env.FAS_LAYOUT_SHOTS&&width===1440)await options.screenshot({path:path.join(process.env.FAS_LAYOUT_SHOTS,`workspace-network-${theme}-${locale}-1440.png`)});
    }
    await options.setViewportSize({width:1024,height:760});
    await options.goto(optionsUrl+'#content');
    const files = await ctx.newPage();
    await files.goto(new URL('files.html', optionsUrl).href);
    await files.getByRole('button', { name: lang === 'ru' ? 'Обновить' : 'Refresh' }).click();
    await files.getByRole('heading', { name: filename }).waitFor();
    await pop.getByRole('button', { name: /^(Сохранить как|Save as)/ }).waitFor();

    await waitForValue(options,async()=>{try{return Number.isFinite((await globalThis.__fasWatchState('priceWatchIntervalMinutes')).priceWatchIntervalMinutes);}catch{return false;}});
    await options.evaluate(async () => {
      const now = Date.now();
      const point = (at, price) => ({ at, source: 'page', price, currency: 'RUB', original: null,
        dutyRub: 500, dutyApproximate: false, card: null, coupon: null, discount: null, offer: null, terms: [] });
      const watch = { id: 'ozon:123456', url: 'https://www.ozon.ru/product/item-123456/',
        title: 'Test product', market: 'Ozon', points: [point(now - 36 * 3600000, 987654321), point(now, 987654000)],
        next: 0, checked: now, error: '', notify: false, intervalMinutes: 0 };
      const variantIds = ['12000061202670642', '12000061202670643'];
      const stablePoints = Array.from({ length: 89 }, (_, i) => ({
        ...point(now - (90 - i) * 60000, 52150), variantId: variantIds[i < 45 ? 0 : 1],
      }));
      const finalPoint = { ...point(now, 53000), coupon: 52743, variantId: variantIds[1] };
      const couponWatch = { ...watch, id: 'ozon:987654', url: 'https://www.ozon.ru/product/item-987654/',
        title: 'Coupon price fixture', points: [...stablePoints, finalPoint] };
      await globalThis.__fasSeedWatches([watch,couponWatch]);
    });
    for (const page of [options, pop, files]) await checkPreferences(page, lang, theme);
    for (const width of [320, 1024]) {
      for (const page of [options, files]) await page.setViewportSize({ width, height: 760 });
      await pop.setViewportSize({ width: width === 320 ? 320 : 360, height: 760 });
      await pop.evaluate(mobile => {
        if (mobile) document.documentElement.dataset.mobile = 'true';
        else delete document.documentElement.dataset.mobile;
      }, width === 320);
      await checkControls(options, '.workspace-tabs a, #appearance .seg label, #o-lang', `Settings ${locale} ${width}px`);
      await checkControls(pop, '.head button, .article-export .seg label, .save .actions button:visible', `Popup ${locale} ${width}px`);
      const secondaryActions=await pop.evaluate(()=>{
        const copy=document.querySelector('.article-export .save .copy-action');
        const prompt=document.querySelector('.article-export .save .analysis-prompt-control');
        if(!copy||!prompt)return null;
        const promptButton=prompt.querySelector('button');
        const a=copy.getBoundingClientRect(),b=promptButton.getBoundingClientRect();
        return {sameRow:Math.abs(a.top-b.top)<=2,ordered:a.right<=b.left+1,label:promptButton.textContent?.trim(),copy:{top:a.top,left:a.left,right:a.right},prompt:{top:b.top,left:b.left,right:b.right},grid:getComputedStyle(copy.parentElement).gridTemplateColumns};
      });
      assert.equal(secondaryActions?.sameRow,true,`Compact copy and AI actions follow the Figma row at ${width}px: ${JSON.stringify(secondaryActions)}`);
      assert.equal(secondaryActions?.ordered,true,`Copy action precedes AI action at ${width}px: ${JSON.stringify(secondaryActions)}`);
      assert.equal(secondaryActions?.label,lang==='ru'?'Для ИИ':'For AI',`AI action label is localized at ${width}px`);
      await assertPopupSurface(pop,'.article-export');
      await checkControls(files, '.utility-nav a, .utility-nav button, .prepared-heading button, .prepared-filters input, .prepared-filters select, .prepared-item .actions a, .prepared-item .actions button, footer a', `Files ${locale} ${width}px`);
      const overflow = await files.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      assert.equal(overflow, false, `Prepared file name overflows at ${width}px`);
      for (const section of ['content', 'file-settings', 'network', 'ozon', 'github', 'data', 'cache', 'recovery', 'about', 'prompts']) {
        await options.goto(optionsUrl + '#' + section);
        const root = options.locator('#' + section);
        await root.waitFor();
        assert.equal(await options.locator('.settings-body > section[id]').count(),1,'Only the selected settings section should be mounted');
        await root.scrollIntoViewIfNeeded();
        await checkControls(options, `#${section} input.field, #${section} textarea.field, #${section} select.field, #${section} button, #${section} a[href], #${section} label.btn`, `Settings ${section} ${locale} ${width}px`);
        if(section==='content'||section==='file-settings') {
          const clipped=await root.locator('.seg label').evaluateAll(labels=>labels.flatMap(label=>{
            const b=label.getBoundingClientRect();const range=document.createRange();const text=[...label.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent?.trim());if(!text)return [];
            range.selectNodeContents(text);return [...range.getClientRects()].some(r=>r.left<b.left-1||r.right>b.right+1||r.top<b.top-1||r.bottom>b.bottom+1)?[label.textContent]:[];
          }));
          assert.deepEqual(clipped,[],`Clipped segmented labels ${section} ${locale} ${width}px`);
        }
        if (process.env.FAS_LAYOUT_SHOTS) {
          fs.mkdirSync(process.env.FAS_LAYOUT_SHOTS, { recursive: true });
          await root.screenshot({path: path.join(process.env.FAS_LAYOUT_SHOTS, `settings-${section}-${theme}-${locale}-${width}.png`)});
        }
      }

      await options.goto(optionsUrl+'#content');
      await options.locator('#o-lang').waitFor();
      if (process.env.FAS_LAYOUT_SHOTS) {
        fs.mkdirSync(process.env.FAS_LAYOUT_SHOTS, { recursive: true });
        for (const [name, page] of [['settings', options], ['popup', pop], ['files', files]]) {
          const shotPath=path.join(process.env.FAS_LAYOUT_SHOTS, `${name}-${theme}-${locale}-${width}.png`);
          if(name==='popup'&&width!==320)await page.locator('.popup').screenshot({path:shotPath,omitBackground:true,scale:'css'});
          else await page.screenshot({path:shotPath});
        }
      }
      for (const section of ['monitor', 'diagnostics']) {
        await options.goto(optionsUrl + '#' + section);
        await options.locator('#' + section).waitFor();
        await checkControls(options, '.workspace-tabs a', `${section} navigation ${locale} ${width}px`);
        if (section === 'monitor') {
          const item = options.locator('.watch-item').filter({ hasText: 'Test product' });
          await item.getByText('Test product').waitFor();
          await options.waitForFunction(() => {
            const svg = document.querySelector('svg.price-plot');
            return !!svg && Math.abs(svg.viewBox.baseVal.width - svg.getBoundingClientRect().width) <= 2;
          });
          const labels = await item.locator('svg.price-plot').evaluate(svg => {
            const yLabels = [...svg.querySelectorAll('g > text')].map(text => ({text: text.textContent, x: text.getBBox().x}));
            const xLabels = [...svg.querySelectorAll(':scope > text')].map(text => ({text: text.textContent, x: text.getBBox().x, width: text.getBBox().width}));
            return {yLabels, xLabels};
          });
          assert.ok(labels.yLabels.every(label => label.x >= 0), `Price labels must not clip at ${width}px`);
          assert.equal(new Set(labels.xLabels.map(label => label.text)).size, labels.xLabels.length, `Time labels must distinguish ticks at ${width}px`);
          for (let i = 1; i < labels.xLabels.length; i++) {
            assert.ok(labels.xLabels[i-1].x + labels.xLabels[i-1].width <= labels.xLabels[i].x + 1,
              `Time labels must not overlap at ${width}px`);
          }
          const couponItem = options.locator('.watch-item').filter({ hasText: 'Coupon price fixture' });
          await couponItem.getByText('Coupon price fixture').waitFor();
          await couponItem.scrollIntoViewIfNeeded();
          await options.waitForFunction(() => {
            const item = [...document.querySelectorAll('.watch-item')].find(el => el.textContent.includes('Coupon price fixture'));
            const svg = item?.querySelector('svg.price-plot');
            return !!svg && Math.abs(svg.viewBox.baseVal.width - svg.getBoundingClientRect().width) <= 2;
          });
          const seriesButtons = couponItem.locator('.price-series-controls button');
          assert.equal(await seriesButtons.count(), 3, 'Both variants must have distinct series controls');
          const seriesLabels = await seriesButtons.allTextContents();
          assert.notEqual(seriesLabels[1], seriesLabels[2], 'Variant labels must be distinguishable');
          const variantLabel = lang === 'ru' ? /Вариант [12]/ : /Variant [12]/;
          assert.ok(seriesLabels.slice(1).every(text => variantLabel.test(text)), 'Unknown variants must have readable labels');
          await seriesButtons.nth(1).click();
          await couponItem.locator('.price-chart-controls strong').filter({ hasText: '45/90' }).waitFor();
          await seriesButtons.nth(2).click();
          await couponItem.locator('.price-chart-controls strong').filter({ hasText: '45/90' }).waitFor();
          await seriesButtons.nth(0).click();
          await couponItem.locator('.price-chart-controls strong').filter({ hasText: '90/90' }).waitFor();
          for (const rawId of ['12000061202670642', '12000061202670643']) {
            assert.ok(!seriesLabels.some(text => text.includes(rawId)), 'Visible labels must not contain raw variant IDs');
          }
          await checkControls(options, '.watch-item:has-text("Coupon price fixture") .price-series-controls button', `Variant controls ${locale} ${width}px`);
          const couponPlot = await couponItem.locator('svg.price-plot').evaluate(svg => {
            const observations = [...svg.querySelectorAll('.price-observation')];
            const last = observations.at(-1);
            const selected = svg.querySelector('.price-current');
            const box = svg.getBoundingClientRect();
            const view = svg.viewBox.baseVal;
            return { count: observations.length, title: last?.querySelector('title')?.textContent,
              lastX: Number(last?.getAttribute('cx')), lastY: Number(last?.getAttribute('cy')),
              selectedX: Number(selected?.getAttribute('cx')), selectedY: Number(selected?.getAttribute('cy')),
              viewWidth: view.width, screenRight: box.right, viewportWidth: document.documentElement.clientWidth };
          });
          assert.equal(couponPlot.count, 90, 'All 90 historical points must be present');
          assert.match(couponPlot.title, /52[\s\u00a0\u202f,]?743/, 'Last point must show the coupon price');
          assert.equal(couponPlot.selectedX, couponPlot.lastX, 'Selection must point to the newest observation');
          assert.equal(couponPlot.selectedY, couponPlot.lastY, 'Selection must use the newest payment price');
          assert.ok(couponPlot.lastX > couponPlot.viewWidth - 14 && couponPlot.screenRight <= couponPlot.viewportWidth + 1,
            'The newest point and chart must be visible at the right edge');
          assert.match(await couponItem.locator('.price-chart-selection strong').innerText(), /52[\s\u00a0\u202f,]?743/,
            'Latest selection must display the coupon price');
          if (process.env.FAS_LAYOUT_SHOTS) {
            await couponItem.screenshot({path: path.join(process.env.FAS_LAYOUT_SHOTS, `monitor-coupon-${theme}-${locale}-${width}.png`)});
          }
          const itemBox = await item.boundingBox();
          const chartBox = await item.locator('.price-chart').boundingBox();
          const plotBox = await item.locator('.price-plot-wrap').boundingBox();
          assert.ok(itemBox && chartBox && plotBox && chartBox.width > itemBox.width * 0.9 &&
            plotBox.width > chartBox.width * 0.8 && chartBox.x >= itemBox.x &&
            chartBox.x + chartBox.width <= itemBox.x + itemBox.width + 1,
          `Chart must fill its card without overflowing at ${width}px`);
        }

        const overflow = await options.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
        assert.equal(overflow, false, `${section} page overflows at ${width}px`);
        if (process.env.FAS_LAYOUT_SHOTS) await options.screenshot({path: path.join(process.env.FAS_LAYOUT_SHOTS, `${section}-${theme}-${locale}-${width}.png`)});
      }
      await options.goto(optionsUrl+'#content');
      await options.locator('#o-lang').waitFor();
    }
    await options.goto(optionsUrl+'#prompts');
    const promptLanguage=options.locator('.prompt-language-select select');
    await promptLanguage.waitFor();
    const uiLanguage=await options.locator('html').getAttribute('lang');
    const settingLanguage=await options.evaluate(async()=>((await chrome.storage.sync.get('settings')).settings?.lang??null));
    const selectedPromptLanguage=lang==='ru'?'en':'ru';
    await promptLanguage.selectOption(selectedPromptLanguage);
    const promptTextarea=options.locator('#prompts textarea');
    const expectedPrefix=selectedPromptLanguage==='ru'?'Разбери приложенный':'Analyze the attached';
    await options.waitForFunction(prefix=>document.querySelector('#prompts textarea')?.value.startsWith(prefix),expectedPrefix);
    assert.equal(await options.locator('html').getAttribute('lang'),uiLanguage,'Changing prompt language must not change UI language');
    assert.equal(await options.evaluate(async()=>((await chrome.storage.sync.get('settings')).settings?.lang??null)),settingLanguage,'Prompt language must not persist to global settings');
    await options.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__copiedPrompt=text;}}});});
    await options.locator('#prompts .analysis-prompt-control .analysis-prompt').click();
    await waitForValue(options,()=>typeof window.__copiedPrompt==='string');
    assert.ok((await options.evaluate(()=>window.__copiedPrompt)).startsWith(expectedPrefix),'Copy must use selected prompt language');
    if(process.env.FAS_LAYOUT_SHOTS)await options.locator('#prompts').screenshot({path:path.join(process.env.FAS_LAYOUT_SHOTS,`prompt-language-${theme}-${locale}.png`)});
    await checkFocus(options, '.workspace-tabs a');
    await checkFocus(pop, '.head button');
    await checkPreparedFocus(files);
  } finally { await ctx.close(); }
}

try {
  await run('light', 'ru-RU');
  await run('dark', 'ru-RU');
  await run('light', 'en-US');
  await run('dark', 'en-US');
  console.log('Settings, popup and prepared files passed layout and keyboard checks.');
} finally { cleanup(); }
