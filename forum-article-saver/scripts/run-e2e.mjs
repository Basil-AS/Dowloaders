// Run every Chromium integration suite even when an earlier suite fails.
// Firefox has a separate launcher and CI gate; never silently skip new Chromium scripts.
import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const order=[
  "e2e-stores.mjs",
  "e2e-layout.mjs",
  "e2e.mjs",
  "e2e-github.mjs",
  "e2e-ozon.mjs",
  "e2e-ozon-listing.mjs",
  "e2e-aliexpress.mjs",
  "e2e-ali-rendered.mjs",
  "e2e-ali-catalogs.mjs",
  "e2e-wildberries.mjs",
  "e2e-amazon-ae.mjs",
  "e2e-uae-listing.mjs",
  "e2e-russian-stores.mjs",
  "e2e-price-watch.mjs",
  "e2e-price-watch-ali.mjs",
  "e2e-price-watch-parallel.mjs",
  "e2e-customs.mjs",
  "e2e-chatgpt.mjs",
  "e2e-parallel.mjs",
  "e2e-4pda-cache.mjs",
  "e2e-offline-retry.mjs",
  "e2e-standalone-4pda.mjs"
];
const found=readdirSync(new URL('./',import.meta.url)).filter(n=>/^e2e(?:-.*)?\.mjs$/.test(n)&&!n.startsWith('e2e-firefox-')).sort();
const suites=[...new Set([...order,...found])];
const results=[];
for(const name of suites){
  console.log('\n=== '+name+' ===');
  const at=Date.now();
  const r=spawnSync(process.execPath,[fileURLToPath(new URL(name,import.meta.url))],{stdio:'inherit',env:process.env,timeout:300000});
  const ok=r.status===0&&!r.error;
  results.push({name,ok,seconds:Math.round((Date.now()-at)/1000),reason:r.error?.code??r.signal??r.status});
  if(!ok)console.error('Suite failed:',name,r.error?.code??r.signal??r.status);
}
console.log('\nChromium integration suite results:');
for(const x of results)console.log((x.ok?'PASS ':'FAIL ')+x.name+' ('+x.seconds+'s)');
const failed=results.filter(x=>!x.ok);
console.log((results.length-failed.length)+'/'+results.length+' suites passed');
if(failed.length)process.exitCode=1;
