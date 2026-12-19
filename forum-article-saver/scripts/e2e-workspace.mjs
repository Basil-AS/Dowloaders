// Installed extension: real routed history UI, local filters, explicit clearing.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launch,cleanup,optionsUrl} from './harness.mjs';
const ctx=await launch();
try{
  const page=await ctx.newPage();
  await page.goto(optionsUrl+'#history');
  const entries=[
    {ts:1700000000000,title:'Example article',site:'Example',url:'https://example.test/a',filename:'a.md',format:'md',count:3},
    {ts:1700000001000,title:'Тестовый товар',site:'Ozon',url:'https://example.test/b',filename:'b.json',format:'json',count:1},
  ];
  await page.evaluate(entries=>chrome.storage.local.set({history:entries}),entries);
  await page.locator('.workspace-tabs a[href="#overview"]').click();
  await page.getByRole('heading',{name:'Последние операции'}).waitFor();
  await page.getByText('Example article',{exact:true}).waitFor();
  assert.equal(await page.locator('.overview-recent li').count(),2);
  assert.deepEqual([...await page.locator('.overview-recent-status').allTextContents()],['Завершено','Завершено']);
  await page.locator('.workspace-tabs a[href="#history"]').click();
  const items=page.locator('.workspace-history li');
  await items.nth(1).waitFor();
  await page.getByRole('searchbox',{name:'Поиск в истории'}).fill('товар');
  await page.locator('.history-count').filter({hasText:'1 / 2'}).waitFor();
  assert.equal(await items.count(),1);
  assert.match(await items.first().innerText(),/Тестовый товар/);
  const dl=page.waitForEvent('download');dl.catch(()=>{});
  await page.getByRole('button',{name:'Экспорт JSON',exact:true}).click();
  assert.deepEqual(JSON.parse(await readFile(await (await dl).path(),'utf8')),entries);
  await page.getByRole('searchbox',{name:'Поиск в истории'}).fill('');
  await page.getByRole('combobox',{name:'Фильтр по сайту'}).selectOption('Example');
  await page.locator('.history-count').filter({hasText:'1 / 2'}).waitFor();
  assert.match(await items.first().innerText(),/Example article/);
  await page.getByRole('button',{name:'Очистить',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Отмена',exact:true}).click();
  assert.equal((await page.evaluate(async()=> (await chrome.storage.local.get('history')).history)).length,2);
  await page.getByRole('button',{name:'Очистить',exact:true}).click();
  await dialog.getByRole('button',{name:'Очистить',exact:true}).click();
  await page.getByText('История пуста',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(async()=> (await chrome.storage.local.get('history')).history),[]);
  await page.locator('.workspace-tabs a[href="#tasks"]').click();
  await page.getByText('Нет задач',{exact:true}).waitFor();
  assert.equal(await page.locator('.settings-body > section[id]').count(),1);
  await page.locator('.workspace-tabs a[href="#files"]').click();
  await page.locator('.prepared-summary[aria-label="Готовые файлы"]').waitFor();
  await page.getByRole('link',{name:'Загрузить пакет по ссылке'}).click();
  const urlInput=page.getByRole('textbox',{name:'Ссылка магазина'});
  await urlInput.fill('https://example.test/unsupported');
  await page.getByRole('button',{name:'Продолжить',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Этот адрес не поддерживается.'}).waitFor();
  await urlInput.fill('https://addons.mozilla.org/en-US/firefox/addon/example-addon/');
  await Promise.all([page.waitForURL(url=>url.pathname.endsWith('/store.html')&&url.searchParams.get('store')==='firefox'&&url.searchParams.get('id')==='example-addon'),page.getByRole('button',{name:'Продолжить',exact:true}).click()]);
  await page.getByRole('heading',{name:'example-addon',exact:true}).waitFor();
  assert.equal(await page.locator('.utility-head').count(),1);
  console.log('Workspace: overview recent operations, history filtering, complete export, confirmed clear, task empty state and shared download route');
}finally{await ctx.close();cleanup();}
