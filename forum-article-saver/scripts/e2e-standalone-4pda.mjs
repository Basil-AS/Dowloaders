// The standalone 4pda_parser.js is a separate public entry point and is not
// bundled with the extension. Exercise its real DOM/UI boundary independently.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';

const script = readFileSync(new URL('../../4pda_parser.js', import.meta.url), 'utf8');

async function runFixture(html, action = 'cancel') {
  const window = new Window({ url: 'https://4pda.to/forum/index.php?showtopic=77' });
  window.document.title = 'Test topic';
  window.document.body.innerHTML = html;
  const alerts = [];
  let requests = 0;
  const logs = [];
  const task = vm.runInNewContext(script, {
    document: window.document,
    window,
    location: window.location,
    URL,
    TextDecoder,
    TextEncoder,
    console: { clear() {}, log: (...args) => logs.push(args.join(' ')) },
    alert: message => alerts.push(String(message)),
    fetch: async () => { requests++; throw new Error('test must not make network requests'); },
    setTimeout,
    clearTimeout,
    Blob,
  }, { timeout: 1000 });
  await Promise.resolve();
  const overlay = window.document.querySelector('.scraper-overlay');
  if (overlay) {
    if (action === 'all') window.document.querySelector('.scr-go').click();
    else window.document.querySelector('.scr-cancel').click();
  }
  await task;
  const result = { alerts, requests, overlay: Boolean(overlay), logs };
  await window.happyDOM.cancelAsync();
  return result;
}

// Standalone output names must use the same Unicode invisibility protection
// as the extension, even though this script is executed outside WXT.
const sanitizerExpression = script.split('\\n').find(line => line.includes('const sanitize = s =>'))?.trim()
  .replace(/^const sanitize = /, '').replace(/;$/, '');
assert.ok(sanitizerExpression, 'standalone sanitize() must remain present');
const sanitize = vm.runInNewContext('(' + sanitizerExpression + ')');
assert.equal(sanitize('report\\u202Ecod.exe'), 'reportcod.exe');
assert.equal(sanitize('a/b:c'), 'a-b-c');

const insidePost = `<table class="ipbtable" data-post="1"><tr><td class="postcolor">
  <script>ipb_pages_array['topic'] = [0,20,999999999]</script>
  <span class="pagelink-menu">999999999 страниц</span>
  <span class="pagelinklast"><a href="?showtopic=77&st=999999999">last</a></span>
</td></tr></table>`;
const ignored = await runFixture(insidePost);
assert.equal(ignored.overlay, true);
assert.equal(ignored.alerts.length, 0);
assert.equal(ignored.requests, 0);

const manyPages = await runFixture('<span class="pagelink-menu">10001 страниц</span>', 'all');
assert.equal(manyPages.overlay, true);
assert.match(manyPages.alerts.join(' '), /Слишком большой экспорт.*максимум 10000/);
assert.equal(manyPages.requests, 0);

const invalid = await runFixture('<span class="pagelink-menu">1000001 страниц</span>');
assert.equal(invalid.overlay, false);
assert.match(invalid.alerts.join(' '), /Некорректная пагинация 4PDA/);
assert.equal(invalid.requests, 0);

console.log('✓ standalone 4PDA parser: false post metadata ignored; valid oversized topic bounded per operation; invalid huge metadata rejected');
