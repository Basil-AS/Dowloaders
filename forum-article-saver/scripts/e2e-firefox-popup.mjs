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
    assert.equal(initial.body, 380, 'initial body should have stable 380px width');
    assert.equal(initial.app, 380, 'empty Preact root must reserve popup width');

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
    assert.equal(loaded.body, 380, 'populated body should not collapse');
    assert.equal(loaded.popup, 380, 'popup should fill body without 100vw clamping');
    assert.ok(loaded.popupHeight <= 561, 'internal popup scroll should fit in Firefox 600px limit');
    assert.ok(loaded.scrollHeight > loaded.popupHeight, 'long popup should scroll internally');
    assert.ok(loaded.height <= 561, 'Firefox popup should not force double-scroll height');
    await page.close();
  }
  // Theme follows the browser's live color-scheme preference; an explicit
  // setting overrides it. Run on Firefox, not a mocked matchMedia implementation.
  const themed = await browser.newPage({ viewport: { width: 380, height: 640 } });
  await themed.setContent('<!doctype html><html><body class="popup-page"><main class="popup">Theme</main></body></html>');
  await themed.addStyleTag({ content: css });
  const color = () => themed.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  await themed.emulateMedia({ colorScheme: 'dark' });
  const dark = await color();
  await themed.emulateMedia({ colorScheme: 'light' });
  const light = await color();
  assert.notEqual(dark,light,'system theme must react when Firefox changes color scheme');
  await themed.emulateMedia({ colorScheme: 'dark' });
  await themed.evaluate(() => document.documentElement.dataset.theme = 'light');
  assert.equal(await color(),light,'explicit light mode must override browser dark mode');
  await themed.emulateMedia({ colorScheme: 'light' });
  await themed.evaluate(() => document.documentElement.dataset.theme = 'dark');
  assert.equal(await color(),dark,'explicit dark mode must override browser light mode');
  await themed.evaluate(() => delete document.documentElement.dataset.theme);
  assert.equal(await color(),light,'auto mode must resume following system mode');
  await themed.close();
  // The shared stylesheet must not impose toolbar width on settings page.
  const options = await browser.newPage({ viewport: { width: 900, height: 700 } });
  await options.setContent('<!doctype html><html><body><div id="app"><main class="opt">Settings</main></div></body></html>');
  await options.addStyleTag({ content: css });
  assert.equal(await options.evaluate(() => document.body.getBoundingClientRect().width), 900);
  await options.close();
  console.log('✓ Firefox popup: stable 380px body before and after Preact, no 100vw collapse, one scrollbar, live auto/light/dark modes, options unaffected');
} finally {
  await browser.close();
}
