// E2E: собранное расширение в настоящем Chromium. Запуск: npm run build && npm run e2e
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, openPopup, optionsUrl, cleanup, SITES, waitForValue } from './harness.mjs';
const results = [];
const check = async (name, fn) => {
  let r;
  try { await fn(); r = ['ok', name]; } catch (e) { r = ['FAIL', `${name}: ${String(e.stack??e.message??e)}`]; }
  results.push(r);
  if (process.env.DEBUG_E2E) console.log(r[0] === 'ok' ? '  ✓' : '  ✗', r[1]);
};

const saveBtn = pop => pop.getByRole('button', { name: /^(Сохранить как|Save as)/ });
async function runDownload(page, pop) {
  const dl = page.waitForEvent('download', { timeout: 15000 });
  dl.catch(() => {});
  await saveBtn(pop).click();
  const d = await dl;
  await pop.waitForSelector('.status p.ok, .status p.err', { timeout: 15000 });
  return { text: fs.readFileSync(await d.path(), 'utf8'), msg: await pop.textContent('.status p') };
}
const bg = page => page.evaluate(() => getComputedStyle(document.querySelector('.popup')??document.body).backgroundColor);

// ───── 1. Тема и язык «как в браузере» ─────
{
  const dark = await launch({ colorScheme: 'dark', locale: 'en-US' });
  const { page, pop } = await openPopup(dark, SITES.habr.url);
  await check('source context uses its local favicon and Figma-aligned provider tile',async()=>{
    assert.equal(await pop.locator('.compact-nav').count(),0,'Essential uses the footer task/history navigation');
    assert.equal(await pop.locator('.foot a').count(),2);
    assert.equal(await pop.locator('.analysis-prompt-control [aria-haspopup="dialog"]').count(),0,'prompt preview moves into the advanced disclosure');
    assert.equal(await pop.locator('.analysis-prompt-control dialog').evaluate(dialog=>dialog.open),false,'prompt preview starts closed');
    assert.ok(await pop.getByRole('link',{name:'Tasks'}).isVisible());
    assert.ok(await pop.getByRole('link',{name:'History'}).isVisible());
    assert.equal(await pop.locator('.source-name b').innerText(),'Хабр');
    assert.equal(await pop.locator('.source-kind').innerText(),'article');
    assert.equal(await pop.locator('.source-identity-article').count(),1);
    assert.equal(await pop.locator('.source-identity-article > .i').count(),1,'recognized site has a check indicator');
    const favicon=pop.locator('.source-favicon img');
    await favicon.evaluate(image=>image.decode());
    assert.match(await favicon.getAttribute('src'),/\/favicons\/habr-com\.png$/);
    assert.equal(await pop.locator('.source-favicon').evaluate(el=>el.getBoundingClientRect().width),36);
    assert.equal(await favicon.evaluate(image=>image.getBoundingClientRect().width),21);
    await pop.locator('.export-details > summary').click();
    await pop.getByRole('button',{name:'Preview prompt'}).click();
    assert.equal(await pop.getByRole('dialog',{name:'Preview prompt'}).isVisible(),true);
    await pop.getByRole('dialog').getByRole('button',{name:'Close'}).click();
  });
  await check('браузер dark + en-US → popup тёмный и на английском', async () => {
    assert.equal(await bg(pop), 'rgb(41, 43, 45)');
    assert.match(await pop.textContent('.source-kind'), /article/);
    assert.ok(await saveBtn(pop).isVisible());
  });
  const opt = await dark.newPage();
  await opt.goto(optionsUrl);
  await opt.waitForSelector('.opt');
  await check('настройки: явная светлая тема перекрывает тёмную ОС', async () => {
    await opt.locator('#o-theme').selectOption('light');
    await waitForValue(opt,async()=>document.documentElement.dataset.theme==='light'&&(await chrome.storage.sync.get('settings')).settings?.theme==='light');
    assert.equal(await opt.evaluate(() => document.documentElement.dataset.theme), 'light');
    assert.equal(await bg(opt), 'rgb(248, 248, 247)');
  });
  await check('popup подхватывает явную тему из настроек', async () => {
    const { pop: p2 } = await openPopup(dark, SITES.habr.url);
    assert.equal(await bg(p2), 'rgb(248, 248, 247)');
  });
  await check('compact AI prompt button follows article export format', async () => {
    assert.equal(await pop.locator('.compact-nav .analysis-prompt-control').count(),0,'AI action must not consume a navigation segment');
    assert.equal(await pop.locator('.save .analysis-prompt-control').count(),1,'AI action should sit with the article export actions');
    await pop.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__analysisPrompt=text;}}});});
    const button=pop.getByRole('button',{name:'Copy AI analysis prompt'});
    await pop.locator('.export-details').evaluate(el=>{el.open=true;});
    for(const [label,prefix] of [
      ['TXT','Analyze the attached TXT.'],
      ['JSON','Analyze the attached JSON.'],
      ['MD','Analyze the attached Markdown.'],
      ['HTML format','Analyze the attached HTML.']
    ]){
      await pop.getByLabel(label,{exact:true}).check();
      await pop.locator('.export-details').evaluate(el=>{el.open=true;});
      await pop.evaluate(()=>{window.__analysisPrompt=null;});
      await button.click();
      await waitForValue(pop,()=>typeof window.__analysisPrompt==='string');
      const prompt=await pop.evaluate(()=>window.__analysisPrompt);
      assert.ok(prompt.startsWith(prefix),label+' must match the selected export format');
      assert.match(prompt,/Immediately after verification.*main thesis/);
      assert.match(prompt,/process every record/);
      assert.match(prompt,/expected count.*independently counted records/);
      assert.doesNotMatch(prompt,/archive|products\[\]/i);
      await waitForValue(pop,()=>document.querySelector('.analysis-prompt')?.getAttribute('data-state')==='copied');
      assert.equal(await button.getAttribute('data-state'),'copied');
      await pop.getByRole('button',{name:'Preview prompt'}).click();
      assert.equal(await pop.getByRole('dialog').locator('textarea').inputValue(),prompt);
      await pop.keyboard.press('Escape');
      await pop.getByRole('dialog').waitFor({state:'hidden'});
    }
    await pop.getByLabel('MD',{exact:true}).check();
    await pop.locator('.export-details').evaluate(el=>{el.open=false;});
  });
  await check('HTML remains available in additional options and exports HTML', async () => {
    await pop.locator('.export-details').evaluate(el=>{el.open=true;});
    await pop.getByLabel('HTML format').check();
    assert.equal(await pop.locator('.html-format-status').textContent(),'HTML · advanced');
    const html=await runDownload(page,pop);
    assert.match(html.text,/^<!doctype html>/i);
    assert.match(html.text,/<meta http-equiv="Content-Security-Policy"/i);
    await pop.getByLabel('MD').check();
    await pop.locator('.export-details').evaluate(el=>{el.open=false;});
  });
  await check('settings expose a theme select and the format radio group in Files', async () => {
    assert.ok(await opt.getByLabel('Theme', { exact: true }).isVisible());
    await opt.goto(optionsUrl+'#file-settings');
    assert.ok(await opt.getByRole('radiogroup', { name: 'Default format', exact: true }).isVisible());
  });
  await opt.goto(optionsUrl+'#content');
  await check('content radio group has its visible name',async()=>assert.ok(await opt.getByRole('radiogroup',{name:'Images',exact:true}).isVisible()));
  await opt.goto(optionsUrl+'#content');
  await check('prepared files follow extension preferences and remain usable at narrow widths', async () => {
    await opt.locator('#o-lang').selectOption('ru');
    await opt.getByRole('heading', { name: /Настройки/ }).first().waitFor();
    await waitForValue(opt,async()=>{const s=(await chrome.storage.sync.get('settings')).settings;return s?.lang==='ru'&&s?.theme==='light'&&document.documentElement.lang==='ru';});
    const files = await dark.newPage();
    await files.goto(new URL('files.html', optionsUrl).href);
    await files.getByText('Нет готовых файлов',{exact:true}).waitFor();
    await files.locator('html[lang="ru"][data-theme="light"]').waitFor({state:'attached'});
    assert.equal(await files.locator('html').getAttribute('lang'), 'ru');
    assert.equal(await bg(files), 'rgb(248, 248, 247)');
    const name = 'article-fixture.md';
    await files.evaluate(filename => new Promise((resolve, reject) => {
      const open = indexedDB.open('fas-export-inbox');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(['files', 'meta'], 'readwrite');
        const blob = new Blob(['# Test'], { type: 'text/plain' });
        const meta = { id: 'fixture', filename, at: Date.now(), size: blob.size, mime: blob.type, copyable: true };
        tx.objectStore('meta').put(meta);
        tx.objectStore('files').put({ ...meta, blob });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    }), name);
    await files.getByRole('button', { name: 'Обновить' }).click();
    const row = files.getByRole('article', { name });
    const copy=row.getByRole('button',{name:'Копировать',exact:true});
    const link=row.getByRole('link',{name:'Скачать',exact:true});
    await copy.waitFor();await link.waitFor();
    assert.equal(await link.getAttribute('download'),name);
    await files.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__preparedText=text;}}});});
    await copy.click();await row.getByRole('status').getByText('Скопировано',{exact:true}).waitFor();
    assert.equal(await files.evaluate(()=>window.__preparedText),'# Test');
    const download=files.waitForEvent('download',{timeout:15000});download.catch(()=>{});
    await link.click();const saved=await download;
    assert.equal(saved.suggestedFilename(),name);
    assert.equal(fs.readFileSync(await saved.path(),'utf8'),'# Test');
    for (const width of [320, 1000]) {
      await files.setViewportSize({ width, height: 700 });
      const heading = await files.getByRole('heading', { level: 1 }).boundingBox();
      const bounds = await row.boundingBox();
      assert.ok(bounds && heading && bounds.y > heading.y && bounds.width >= 280 && bounds.x + bounds.width <= width);
    }
    await row.getByRole('button', { name: 'Удалить' }).click();
    const dialog = files.getByRole('dialog');
    assert.match(await dialog.innerText(), /article-fixture\.md/);
    await files.keyboard.press('Escape');
    assert.equal(await row.count(), 1);
    await row.getByRole('button', { name: 'Удалить' }).click();
    await dialog.getByRole('button', { name: 'Удалить' }).click();
    await files.getByText('Нет готовых файлов').waitFor();
    await files.close();
  });
  await dark.close();
}

// ───── 2. Основной сценарий (ru, светлая) ─────
const ctx = await launch({ colorScheme: 'light', locale: 'ru-RU' });
const anchor = await ctx.newPage();
await anchor.goto('about:blank');

const opt = await ctx.newPage();
await opt.goto(optionsUrl);
await opt.waitForSelector('.opt');
await check('браузер ru-RU → настройки на русском, светлая тема', async () => {
  assert.match(await opt.textContent('h1'), /Настройки/);
  assert.equal(await bg(opt), 'rgb(248, 248, 247)');
});
await opt.goto(optionsUrl+'#file-settings');
await opt.getByLabel('Markdown').check({ force: true });
await opt.waitForTimeout(300);
await opt.goto(optionsUrl+'#file-settings');
await check('настройки: превью имени получило .md', async () => assert.ok((await opt.textContent('.preview .mono')).endsWith('.md')));
await opt.goto(optionsUrl+'#file-settings');
await opt.waitForSelector('.opt');
await check('настройки: значение пережило перезагрузку', async () => assert.equal(await opt.getByLabel('Markdown').isChecked(), true));
await opt.goto(optionsUrl+'#file-settings');
await check('настройки: шаблон имени — вставка поля кликом', async () => {
  await opt.getByRole('button', { name: '{id}' }).click();
  await opt.waitForTimeout(200);
  assert.match(await opt.locator('#o-tpl').inputValue(), /\{id\}$/);
  await opt.locator('#o-tpl').fill('{date} - [{site}] - {title}');
  await opt.locator('#o-tpl').blur();
});

for (const [name, s] of Object.entries(SITES)) {
  const { page, pop } = await openPopup(ctx, s.url);
  if (name === 'unsupported') {
    await check('unsupported: пояснение и список сайтов', async () => {
      assert.match(await pop.textContent('.popup'), /нельзя/);
      const supported = pop.locator('.sites li');
      assert.equal(await supported.count(), 8);
      assert.equal(await supported.filter({ hasText: /Chrome Web Store, Firefox Add-ons, Edge Add-ons.*CRX \/ XPI/ }).count(), 1);
      assert.equal(await supported.filter({ hasText: /Google Play, RuStore, AppGallery.*APK \/ APKS/ }).count(), 1);
    });
    continue;
  }
  const expectAmount = ['discourse', '4pda'].includes(name);
  const expectComments = ['habr', 'reddit'].includes(name);
  await check(`${name}: определён`, async () => assert.ok(await saveBtn(pop).isVisible()));
  await check(`${name}: «Объём» ${expectAmount ? 'есть' : 'скрыт'}, «Комментарии» ${expectComments ? 'есть' : 'скрыты'}`, async () => {
    assert.equal(await pop.locator('input[type=range]').count(), expectAmount ? 1 : 0);
    assert.equal(await pop.locator('select#cm').count(), expectComments ? 1 : 0);
    if(expectComments){
      assert.equal(await pop.locator('#cm').inputValue(),'include');
      assert.match(await pop.locator('#cm option[value="include"]').innerText(),/с комментариями|with comments/i);
      await pop.locator('#cm').selectOption('exclude');
      assert.equal(await pop.locator('#cm').inputValue(),'exclude');
      await pop.locator('#cm').selectOption('include');
      assert.equal(await pop.locator('#cm').inputValue(),'include');
    }
  });
  let out;
  await check(`${name}: скачивание .md`, async () => {
    out = await runDownload(page, pop);
    assert.match(out.text, /^# /);
    assert.match(out.msg, /Сохранено/);
  });
  if (!out) continue;
  if (name === 'article') {
    await check('article (любой сайт): основной текст без меню и подвала', () => {
      assert.match(out.text, /Это длинный абзац/);
      assert.match(out.text, /\[источник\]\(https:\/\/example\.org\/x\)/);
      assert.doesNotMatch(out.text, /Подвал сайта|Главная/);
    });
  }
  if (name === 'discourse') {
    await check('discourse: 45 постов, цитата и код', () => {
      assert.equal((out.text.match(/^\*\*\d+ /gm) || []).length, 45);
      assert.match(out.text, /> user1\n/);
      assert.match(out.text, /```\nls -la\n```/);
      assert.match(out.msg, /45 сообщений/);
    });
    await check('discourse: «последние 20%» → 9 постов', async () => {
      await pop.locator('input[type=range]').fill('20');
      const o2 = await runDownload(page, pop);
      assert.equal((o2.text.match(/^\*\*\d+ /gm) || []).length, 9);
    });
    await check('discourse: JSON валиден', async () => {
      await pop.getByLabel('JSON').check({ force: true });
      const dl = await runDownload(page, pop);
      assert.equal(JSON.parse(dl.text).items.length, 9);
      await pop.getByLabel('MD').check({ force: true });
    });
  }
  if (name === 'habr') {
    await check('habr: комментарии выключаются', async () => {
      await pop.locator('#cm').selectOption('exclude');
      const o2 = await runDownload(page, pop);
      assert.doesNotMatch(o2.text, /корень/);
      assert.match(o2.text, /текст/);
      await pop.locator('#cm').selectOption('include');
    });
  }
}

await check('habr: readable article feed is not exported as a single article', async () => {
  const url='https://habr.com/ru/articles/';
  const teaser='Synthetic readable article preview with ordinary text, commas and enough words to trigger reader detection. '.repeat(16);
  await ctx.route(url,r=>r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<html><head><title>Articles</title></head><body><main><article><h2><a href="/ru/articles/123/">First teaser</a></h2><p>'+teaser+'</p></article><article><h2><a href="/ru/articles/456/">Second teaser</a></h2><p>'+teaser+'</p></article></main></body></html>'}));
  const {page,pop}=await openPopup(ctx,url);
  try{
    await pop.locator('.popup[data-site-state="unsupported"]').waitFor();
    assert.equal(await saveBtn(pop).count(),0);
    assert.equal(await pop.getByRole('button',{name:'Копировать промпт для ИИ',exact:true}).count(),0);
    assert.match(await pop.textContent('.popup'),/нельзя/);
  }finally{await pop.close();await page.close();await ctx.unroute(url);}
});

// ───── 3. История и «Все вкладки» ─────
const { pop: hp } = await openPopup(ctx, SITES.habr.url);
await check('история: записи видны в popup', async () => assert.ok((await hp.locator('.recent li').count()) >= 3));
await check('история: очистка', async () => {
  await hp.locator('.recent summary').click();
  await hp.getByRole('button', { name: 'Очистить', exact: true }).click();
  await hp.waitForTimeout(300);
  assert.equal(await hp.locator('.recent li').count(), 0);
});
for (const k of ['discourse', 'reddit', '4pda']) await (await ctx.newPage()).goto(SITES[k].url);
await check('все вкладки: сохраняет известные площадки', async () => {
  await hp.locator('.export-details summary').click();
  await hp.getByRole('button', { name: 'Сохранить все вкладки' }).click();
  await hp.waitForFunction(() => /Сохранено вкладок: \d+ из \d+/.test(document.querySelector('.status p')?.textContent ?? ''), null, { timeout: 30000 });
  const m = (await hp.textContent('.status p')).match(/(\d+) из (\d+)/);
  assert.ok(Number(m[1]) >= 4 && m[1] === m[2], m[0]);
});

await ctx.close();
cleanup();
for (const [st, n] of results) console.log(st === 'ok' ? '✓' : '✗', n);
const failed = results.filter(r => r[0] !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
