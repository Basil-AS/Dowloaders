import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, launch, openPopup, optionsUrl, SITES } from './harness.mjs';

// Check the clickable rectangles and the text they contain. Avoid screenshots
// so small changes in font rasterization between Chromium builds are harmless.
async function checkControls(page, selector, description) {
  const errors = await page.locator(selector).evaluateAll(controls => {
    const issues = [];
    if (!controls.length) return ['missing controls'];
    const boxes = [];
    for (const control of controls) {
      const box = control.getBoundingClientRect();
      const name = control.innerText.trim() || control.getAttribute('aria-label') || control.id;
      if (!box.width || !box.height || box.left < -1 || box.right > document.documentElement.clientWidth + 1) {
        issues.push(`${name} outside viewport (${box.left}, ${box.right})`);
      }
      if (control.scrollWidth > control.clientWidth + 1) issues.push(`${name} has clipped content`);
      for (const other of boxes) {
        if (Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left) > 1 &&
            Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top) > 1) {
          issues.push(`${other.name} overlaps ${name}`);
        }
      }
      boxes.push({ name, box });
    }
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

async function checkPreferences(page, lang, theme) {
  await page.waitForFunction(expected => document.documentElement.lang === expected, lang);
  const colors = await page.evaluate(() => {
    const style = getComputedStyle(document.body);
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
    const options = await ctx.newPage();
    await options.goto(optionsUrl);
    await options.locator('#o-lang').waitFor();
    const files = await ctx.newPage();
    await files.goto(new URL('files.html', optionsUrl).href);
    await files.getByText(lang === 'ru' ? 'Нет готовых файлов' : 'No prepared files').waitFor();
    await pop.getByRole('button', { name: /^(Сохранить как|Save as)/ }).waitFor();

    await options.evaluate(async () => {
      const now = Date.now();
      const point = (at, price) => ({ at, source: 'page', price, currency: 'RUB', original: null,
        dutyRub: 500, dutyApproximate: false, card: null, coupon: null, discount: null, offer: null, terms: [] });
      const watch = { id: 'ozon:123456', url: 'https://www.ozon.ru/product/item-123456/',
        title: 'Test product', market: 'Ozon', points: [point(now - 86400000, 12000), point(now, 10500)],
        next: 0, checked: now, error: '', notify: false, intervalMinutes: 0 };
      await chrome.storage.local.set({ ['priceWatch:' + watch.id]: watch });
    });
    for (const page of [options, pop, files]) await checkPreferences(page, lang, theme);
    for (const width of [320, 1024]) {
      for (const page of [options, files]) await page.setViewportSize({ width, height: 760 });
      await pop.setViewportSize({ width: width === 320 ? 320 : 380, height: 760 });
      await pop.evaluate(mobile => {
        if (mobile) document.documentElement.dataset.mobile = 'true';
        else delete document.documentElement.dataset.mobile;
      }, width === 320);
      await checkControls(options, '.workspace-tabs a, #appearance .seg label, #o-lang, #content .seg label', `Settings ${locale} ${width}px`);
      await checkControls(pop, '.head button, .article-export .seg label, .save .actions button', `Popup ${locale} ${width}px`);
      await checkControls(files, 'header button, footer a', `Files ${locale} ${width}px`);
      if (process.env.FAS_LAYOUT_SHOTS) {
        fs.mkdirSync(process.env.FAS_LAYOUT_SHOTS, { recursive: true });
        for (const [name, page] of [['settings', options], ['popup', pop], ['files', files]]) {
          await page.screenshot({path: path.join(process.env.FAS_LAYOUT_SHOTS, `${name}-${theme}-${locale}-${width}.png`)});
        }
      }
      for (const section of ['monitor', 'diagnostics']) {
        await options.goto(optionsUrl + '#' + section);
        await options.locator('#' + section).waitFor();
        await checkControls(options, '.workspace-tabs a', `${section} navigation ${locale} ${width}px`);
        if (section === 'monitor') {
          const item = options.locator('.watch-item');
          await item.getByText('Test product').waitFor();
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
      await options.goto(optionsUrl);
      await options.locator('#o-lang').waitFor();
    }
    await checkFocus(options, '.workspace-tabs a');
    await checkFocus(pop, '.head button');
    await checkFocus(files, 'header button, footer a');
  } finally { await ctx.close(); }
}

try {
  await run('light', 'ru-RU');
  await run('dark', 'ru-RU');
  await run('light', 'en-US');
  await run('dark', 'en-US');
  console.log('Settings, popup and prepared files passed layout and keyboard checks.');
} finally { cleanup(); }
