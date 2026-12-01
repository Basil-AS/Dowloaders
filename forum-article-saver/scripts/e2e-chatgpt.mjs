// Real Chromium extension; mock transcript and resource, no live account.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, openPopup, cleanup } from './harness.mjs';
const ctx=await launch();
const url='https://chatgpt.com/c/12345678';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=','base64');
try{
  await ctx.route('https://chatgpt.com/**',r=>{
    const u=new URL(r.request().url());
    if(u.pathname==='/image.png')return r.fulfill({status:200,contentType:'image/png',body:png});
    if(u.pathname==='/backend-api/conversation/12345678')return r.fulfill({status:401,body:'Unauthorized'});
    return r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<html><head><title>Test conversation - ChatGPT</title></head><body><main><div data-message-author-role="user" data-message-id="u1">Hello</div><div data-message-author-role="assistant" data-message-id="a1"><p><b>Answer</b></p><img src="/image.png" alt="Example"><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><pre><code class="language-python">if True:\n    print(1)</code></pre></div></main></body></html>'});
  });
  const {page,pop}=await openPopup(ctx,url);
  await pop.getByText('Test conversation',{exact:true}).waitFor();
  await pop.getByLabel('Markdown').check({force:true});
  await pop.locator('#chat-images').selectOption('download');
  const dl=page.waitForEvent('download',{timeout:20000});dl.catch(()=>{});
  await pop.getByRole('button',{name:/^(Сохранить как|Save as)/}).click();
  const file=await dl;
  assert.match(file.suggestedFilename(),/\.zip$/);
  const bytes=fs.readFileSync(await file.path());
  assert.equal(bytes.readUInt32LE(0),0x04034b50);
  assert.ok(bytes.includes(Buffer.from('resources/1-Example.png')));
  assert.ok(bytes.includes(Buffer.from('| --- | --- |')));
  assert.ok(bytes.includes(Buffer.from('    print(1)')));
  assert.ok(bytes.includes(png));
  console.log('✓ ChatGPT DOM fallback, Markdown, resources ZIP and preserved code');
}finally{await ctx.close();cleanup();}
