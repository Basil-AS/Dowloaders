// Regression test: Firefox popup sizing, including the empty/async Preact state.
// Use real Firefox's layout engine with the CSS + markup from the built extension.
// Does not pretend to emulate Zen's entire toolbar UI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { firefox } from 'playwright-core';

const dist = path.resolve('dist/firefox-mv3');
const popupHtml = fs.readFileSync(path.join(dist, 'popup.html'), 'utf8');
assert.match(popupHtml, /<body\s+class=["']popup-page["']/,
  'Firefox popup HTML must set a width-bearing class on body before scripts execute');

const cssFiles = [];
function visit(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) visit(file);
    else if (file.endsWith('.css')) cssFiles.push(file);
  }
}
visit(dist);
const css = cssFiles.map(f => fs.readFileSync(f, 'utf8')).join('\n');
assert.match(css, /body\.popup-page/,
  'built Firefox extension must include the popup body sizing rules');

const browser = await firefox.launch({ headless: true });
try {
  for (const viewportWidth of [32, 48, 320, 380, 640]) {
    const page = await browser.newPage({ viewport: { width: viewportWidth, height: 800 } });
    // The toolbar may start at a tiny intrinsic viewport before Firefox has
    // calculated its popup size. On a cold start Preact may render nothing.
    await page.setContent('<!doctype html><html><body class="popup-page"><div id="app"></div></body></html>');
    await page.addStyleTag({ content: css });
    const initial = await page.evaluate(() => ({
      body: document.body.getBoundingClientRect().width,
      app: document.querySelector('#app').getBoundingClientRect().width,
    }));
    assert.equal(initial.body, 360, 'initial body should have stable 360px width');
    assert.equal(initial.app, 360, 'empty Preact root must reserve popup width');

    await page.evaluate(() => {
      const main = document.createElement('main');
      main.className = 'popup';
      main.innerHTML = '<header class="head"><h1>Forum & Article Saver</h1></header>' +
        '<section class="controls"><div class="row"><label>Ozon</label><button class="btn">Collect</button></div></section>'.repeat(40);
      document.getElementById('app').append(main);
    });
    const loaded = await page.evaluate(() => ({
      body: document.body.getBoundingClientRect().width,
      popup: document.querySelector('.popup').getBoundingClientRect().width,
      popupHeight: document.querySelector('.popup').getBoundingClientRect().height,
      scrollHeight: document.querySelector('.popup').scrollHeight,
      height: document.body.getBoundingClientRect().height,
    }));
    assert.equal(loaded.body, 360, 'populated body should not collapse');
    assert.equal(loaded.popup, 360, 'popup should fill body without 100vw clamping');
    assert.ok(loaded.popupHeight <= 561, 'internal popup scroll should fit in Firefox 600px limit');
    assert.ok(loaded.scrollHeight > loaded.popupHeight, 'long popup should scroll internally');
    assert.ok(loaded.height <= 561, 'Firefox popup should not force double-scroll height');
    await page.close();
  }
  // Theme follows the browser's live color-scheme preference; an explicit
  // setting overrides it. Run on Firefox, not a mocked matchMedia implementation.
  const themed = await browser.newPage({ viewport: { width: 360, height: 640 } });
  await themed.setContent('<!doctype html><html><body class="popup-page"><main class="popup">Theme</main></body></html>');
  await themed.addStyleTag({ content: css });
  const color = () => themed.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  async function checkControlContrast() {
    const series = ['--series-teal', '--series-blue', '--series-amber', '--series-pink', '--series-green', '--series-violet'];
    const luminance = await themed.evaluate(series => {
      const style = getComputedStyle(document.documentElement);
      const canvas = document.createElement('canvas').getContext('2d');
      const result = {};
      for (const token of ['--line-strong', '--bg', '--surface', '--accent', '--accent-soft', ...series]) {
        canvas.fillStyle = style.getPropertyValue(token).trim();
        canvas.fillRect(0, 0, 1, 1);
        const [r, g, b] = Array.from(canvas.getImageData(0, 0, 1, 1).data, n => {
          const value = n / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        result[token] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      return result;
    }, series);
    for (const [front, back, minimum] of [
      ['--line-strong', '--surface', 3], ['--line-strong', '--bg', 3],
      ['--accent', '--accent-soft', 4.5],
      ...series.flatMap(token => [[token, '--surface', 3], [token, '--accent-soft', 3]]),
    ]) {
      const [darkest, lightest] = [luminance[front], luminance[back]].sort((a, b) => a - b);
      const ratio = (lightest + 0.05) / (darkest + 0.05);
      assert.ok(ratio >= minimum, `${front} on ${back}: ${ratio.toFixed(2)} < ${minimum}`);
    }
  }
  await themed.emulateMedia({ colorScheme: 'dark' });
  const dark = await color();
  await checkControlContrast();
  await themed.emulateMedia({ colorScheme: 'light' });
  const light = await color();
  await checkControlContrast();
  assert.notEqual(dark,light,'system theme must react when Firefox changes color scheme');
  await themed.emulateMedia({ colorScheme: 'dark' });
  await themed.evaluate(() => document.documentElement.dataset.theme = 'light');
  assert.equal(await color(),light,'explicit light mode must override browser dark mode');
  await themed.emulateMedia({ colorScheme: 'light' });
  await themed.evaluate(() => document.documentElement.dataset.theme = 'dark');
  assert.equal(await color(),dark,'explicit dark mode must override browser light mode');
  await checkControlContrast();
  await themed.evaluate(() => delete document.documentElement.dataset.theme);
  assert.equal(await color(),light,'auto mode must resume following system mode');
  await themed.close();
  // Android is a full-page add-on surface, not a 360px toolbar panel. Test
  // narrow portrait, large-font and landscape viewports in real Gecko layout.
  for (const width of [280,320,360,393,600,800]) {
    const mobile = await browser.newPage({ viewport: { width, height: 760 }, hasTouch: true });
    await mobile.setContent('<!doctype html><html data-mobile="true"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body class="popup-page"><div id="app">' +
      '<main class="popup"><header class="head"><div class="head-top">' +
      '<div class="where"><b>ChatGPT</b><span>conversation</span></div>' +
      '<div class="head-actions"><button class="icon-btn">Theme</button><button class="icon-btn">Settings</button></div>' +
      '</div></header><section class="controls"><div class="row"><span class="lbl">Формат</span>' +
      '<div class="seg grow"><label><input type="radio">MD</label><label><input type="radio">TXT</label>' +
      '<label><input type="radio">JSON</label></div></div><div class="row"><label>HTML format<input type="checkbox"></label></div>' +
      '<div class="row"><label for="options">Category</label><select class="field" id="options"><option>Categories</option></select></div>' +
      '<div class="actions"><button class="btn primary">Скачать</button><button class="btn">Копировать</button></div></section>' +
      '<section class="mobile-ready"><button class="btn primary">Открыть файл на странице</button></section>' +
      '<section class="recent"><a href="#">Saved article</a></section></main></div></body></html>');
    await mobile.addStyleTag({content:css});
    const result = await mobile.evaluate(() => {
      const row = document.querySelector('.controls > .row');
      const segments = [...document.querySelectorAll('.seg label')];
      const rect = document.body.getBoundingClientRect();
      return {
        vw:window.innerWidth, body:rect.width,
        scroll:document.documentElement.scrollWidth,
        row:row.getBoundingClientRect().width,
        segments:segments.map(x=>x.getBoundingClientRect().width),
        minButton:Math.min(...[...document.querySelectorAll('button')].map(x=>x.getBoundingClientRect().height)),
      };
    });
    assert.equal(result.body,width,'Android body should fill actual viewport width');
    assert.ok(result.scroll<=width+1, 'Android popup must not overflow horizontally: '+JSON.stringify(result));
    assert.ok(result.segments.every(x=>x>=40),'mobile format choices must be usable');
    assert.ok(result.minButton>=44,'all tap targets must be at least 44px tall');
    await mobile.close();
  }
  const mobileOptions=await browser.newPage({viewport:{width:320,height:760},hasTouch:true});
  await mobileOptions.setContent('<!doctype html><html data-mobile="true"><body><div id="app"><main class="opt">' +
    '<header class="opt-head"><h1>Настройки</h1></header><nav><a href="#a">Оформление</a><a href="#b">Экспорт</a>' +
    '<a href="#c">GitHub</a><a href="#d">Кэш</a></nav><div><section id="a"><h2>Оформление</h2>' +
    '<div class="setting"><label class="label">Тема</label><div class="ctl">' +
    '<div class="seg"><label><input type="radio">Как в браузере</label>' +
    '<label><input type="radio">Светлая</label><label><input type="radio">Тёмная</label></div>' +
    '</div></div><div class="setting stack"><label class="label">Шаблон имени</label>' +
    '<div class="ctl"><input class="field wide" value="Filename"></div></div>' +
    '</section></div></main></div></body></html>');
  await mobileOptions.addStyleTag({content:css});
  const optWidth=await mobileOptions.evaluate(()=>({
    body:document.body.getBoundingClientRect().width,
    scroll:document.documentElement.scrollWidth,
    menu:document.querySelector('.opt nav').scrollWidth,
    field:document.querySelector('.opt .field').getBoundingClientRect().width,
  }));
  assert.equal(optWidth.body,320);
  assert.ok(optWidth.scroll<=321,'Android options must not overflow: '+JSON.stringify(optWidth));
  assert.ok(optWidth.field>200,'mobile settings input must fill the available width');
  await mobileOptions.close();
  // Regression: hidden navigation must not leave the workspace in the 180px sidebar.
  for(const width of [320,640,1236]){
    const page=await browser.newPage({viewport:{width,height:800}});
    await page.setViewportSize({width,height:800});
    await page.setContent('<!doctype html><html><body><div id="app"><div class="opt diagnostics-mode"><header class="opt-head"><h1>Diagnostics</h1></header><nav>Settings</nav><div><section id="diagnostics"><h2>Tasks</h2><details class="debug-panel" open><summary>Log</summary><div class="debug-filters">'+('<select class="field"><option>All sites and tasks</option></select>').repeat(4)+'</div><div class="debug-events"><div class="debug-event">Long diagnostics text</div></div></details></section></div></div></div></body></html>');
    await page.addStyleTag({content:css});
    const result=await page.evaluate(()=>({section:document.querySelector('#diagnostics').getBoundingClientRect().width,available:document.querySelector('.opt').clientWidth,scroll:document.documentElement.scrollWidth}));
    assert.ok(result.section>=Math.min(950,width-50),'Diagnostics must fill the workspace: '+JSON.stringify(result));
    assert.ok(result.scroll<=width+1,'Diagnostics must not overflow: '+JSON.stringify(result));
    await page.close();
  }
  // The shared stylesheet must not impose toolbar width on settings page.
  const options = await browser.newPage({ viewport: { width: 900, height: 700 } });
  await options.setViewportSize({ width: 900, height: 700 });
  await options.setContent('<!doctype html><html><body><div id="app"><main class="opt">Settings</main></div></body></html>');
  await options.addStyleTag({ content: css });
  assert.equal(await options.evaluate(() => document.body.getBoundingClientRect().width), 900);
  await options.close();
  console.log('✓ Firefox popup: stable 360px body before and after Preact, no 100vw collapse, one scrollbar, live themes, 280–800px Android layout and touch targets, options unaffected');
} finally {
  await browser.close();
}
