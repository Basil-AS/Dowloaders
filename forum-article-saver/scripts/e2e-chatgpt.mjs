// Real Chromium extension; mock transcript and resource, no live account.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, openPopup, cleanup, optionsUrl } from './harness.mjs';
const ctx=await launch();
const url='https://chatgpt.com/c/12345678';
const longUrl='https://chatgpt.com/c/87654321';
const mapping={};
let parent=null;
for(let i=0;i<80;i++){
  const id='message-'+i;
  mapping[id]={id,parent,message:{id,author:{role:i%2?'assistant':'user'},
    ...(i%2&&{channel:'final'}),recipient:'all',
    content:{content_type:'text',parts:[i%2?'**Complete answer '+i+'**\\n\\n```js\\nconst line = '+i+';\\n```':'Question '+i]}}};
  parent=id;
}
mapping.private={id:'private',parent:'message-50',message:{id:'private',author:{role:'assistant'},
  channel:'analysis',content:{content_type:'text',parts:['PRIVATE REASONING']}}};
const modernTurns=Array.from({length:230},(_,i)=>({
  id:'message-'+i, author:{role:i%2?'assistant':'user'},recipient:'all',
  content:{content_type:'text',parts:[i%2?'**Complete answer '+i+'**\n\nconst line = '+i+';':'Question '+i]},
}));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=','base64');
try{
  await ctx.route('https://chatgpt.com/**',r=>{
    const u=new URL(r.request().url());
    if(u.pathname==='/image.png')return r.fulfill({status:200,contentType:'image/png',body:png});
    if(u.pathname==='/backend-api/conversation/12345678')return r.fulfill({status:401,body:'Unauthorized'});
    if(u.pathname==='/backend-api/conversations/87654321'){
      const before=u.searchParams.get('before');
      const rows=before==='message-130'?modernTurns.slice(30,130)
        :before==='message-30'?modernTurns.slice(0,30):modernTurns.slice(130);
      const previous=!before || before==='message-130';
      return r.fulfill({status:200,contentType:'application/json',
        body:JSON.stringify({conversation_id:'87654321',messages:rows,
          page_info:{start_cursor:rows[0].id,has_previous_page:previous,has_next_page:!!before}})});
    }
    if(u.pathname==='/backend-api/conversation/87654321')return r.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({conversation_id:'87654321',current_node:'message-79',mapping})});
    if(u.pathname==='/c/87654321')return r.fulfill({status:200,contentType:'text/html; charset=utf-8',
      body:'<html><head><title>Long conversation - ChatGPT</title></head><body><main><div data-message-author-role="assistant" data-message-id="message-79">Short DOM preview</div></main></body></html>'});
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
  // API-first export: 80 messages exist in the opened response, but only
  // a truncated last message exists in the visible DOM.
  const {page:longPage,pop:longPop}=await openPopup(ctx,longUrl);
  await longPop.getByText('Long conversation',{exact:true}).waitFor();
  await longPop.getByLabel('Markdown').check({force:true});
  await longPop.locator('#chat-images').selectOption('none');
  await longPop.emulateMedia({colorScheme:'light'});
  const toggle = longPop.getByRole('button',{name:'Переключить тему'});
  await toggle.click();
  await longPop.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  assert.equal(await toggle.getAttribute('title'),'Включить светлую тему');
  await toggle.click();
  await longPop.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  assert.equal(await longPop.getByRole('button',{name:'Настройки'}).count(),1,
    'settings must have its own clear action separate from theme switching');
  const longDownload=longPage.waitForEvent('download',{timeout:20000});
  longDownload.catch(()=>{});
  await longPop.getByRole('button',{name:/^(Сохранить как|Save as)/}).click();
  const longFile=await longDownload;
  assert.match(longFile.suggestedFilename(),/\.md$/);
  const markdown=fs.readFileSync(await longFile.path(),'utf8');
  assert.match(markdown,/Question 0/);
  assert.match(markdown,/Complete answer 79/);
  assert.match(markdown,/const line = 79/);
  assert.match(markdown,/Complete answer 229/);
  assert.match(markdown,/Question 0/);
  assert.ok(!markdown.includes('Short DOM preview'), 'never replace a full API turn with a shortened DOM preview');
  assert.ok(!markdown.includes('PRIVATE REASONING'));
  console.log('✓ ChatGPT complete 230-turn paginated API export, current-branch privacy, visible-page match and working theme control');

  for(const [site,address,userTag,answerTag] of [
    ['Claude','https://claude.ai/share/abc123','data-testid="user-message"','data-testid="assistant-message"'],
    ['Gemini','https://gemini.google.com/app/abc123','class="user-query-container"','class="response-content"'],
    ['Google AI Studio','https://aistudio.google.com/prompts/example','data-turn-role="User"','data-turn-role="Model"'],
    ['DeepSeek','https://chat.deepseek.com/a/chat/s/example','class="fbb737a4 ds-message"','class="ds-markdown ds-assistant-message-main-content ds-message"'],
  ]){
    await ctx.route(address,r=>r.fulfill({contentType:'text/html; charset=utf-8',body:`
      <title>Sample - ${site}</title>
      <main style="height:150px;overflow-y:auto">
        <div ${userTag} style="height:300px">Middle question</div>
        <div ${answerTag}>Last answer<button>ignored control</button>${site==='DeepSeek'?'<div class="ds-think-content"><div class="ds-markdown">PRIVATE_THINK</div></div>':''}</div>
      </main>
      <script>
        const box=document.querySelector('main');
        box.scrollTop=box.scrollHeight;
        box.onscroll=()=>{
          if(box.scrollTop>1)return;
          box.onscroll=null;
          setTimeout(()=>box.insertAdjacentHTML('afterbegin','<div ${userTag}>First question</div>'),450);
        };
      </script>`}));
    const {page:tab,pop:popup}=await openPopup(ctx,address);
    await popup.locator('#chat-images').selectOption('none');
    await popup.getByLabel('Markdown').check({force:true});
    const pending=tab.waitForEvent('download',{timeout:50000});
    pending.catch(()=>{});
    await popup.getByRole('button',{name:/^(Сохранить как|Save as)/}).click();
    const text=fs.readFileSync(await (await pending).path(),'utf8');
    assert.match(text,/First question[\s\S]*Middle question[\s\S]*Last answer/);
    assert.equal(text.split('Middle question').length,2);
    assert.doesNotMatch(text,/ignored control|PRIVATE_THINK/);
    console.log('✓ '+site+' lazy history and message order');
  }

  // Cancellation is routed by run ID through the same workspace control
  // as 4PDA. A stale cancellation must not touch the live request.
  const cancelId='11223344',cancelUrl='https://chatgpt.com/c/'+cancelId;
  let release;const held=new Promise(resolve=>{release=resolve;});
  let downloads=0;
  await ctx.route(new RegExp('^https://chatgpt\\.com/backend-api/conversations/'+cancelId+'(?:\\?|$)'),async route=>{
    await held;
    await route.fulfill({contentType:'application/json',body:JSON.stringify({conversation_id:cancelId,messages:modernTurns.slice(0,2),page_info:{has_previous_page:false,has_next_page:false}})}).catch(()=>{});
  });
  try{
    const {page:cancelPage,pop:cancelPop}=await openPopup(ctx,cancelUrl);
    cancelPage.on('download',()=>{downloads++;});
    const requested=cancelPage.waitForRequest(r=>r.url().includes('/backend-api/conversations/'+cancelId),{timeout:20000});
    requested.catch(()=>{});
    await cancelPop.getByRole('button',{name:/^(Сохранить как|Save as)/}).click();
    await requested;
    const workspace=await ctx.newPage();await workspace.goto(optionsUrl+'#tasks');
    const cancel=workspace.getByRole('button',{name:'Остановить экспорт',exact:true});
    await cancel.waitFor({timeout:15000});
    const running=await workspace.evaluate(async()=>{
      const work=await chrome.runtime.sendMessage({type:'fas/work'});
      return work.tabs.find(t=>t.phase.kind==='run'&&t.phase.adapter==='chatgpt');
    });
    assert.ok(running?.phase.runId);
    assert.deepEqual(await workspace.evaluate(tabId=>chrome.runtime.sendMessage({type:'fas/work-cancel',tabId,runId:'obsolete-fixture'}),running.tabId),{ok:false});
    await cancel.click();
    await workspace.waitForFunction(async id=>{
      const work=await chrome.runtime.sendMessage({type:'fas/work'});
      return work.tabs.some(t=>t.phase.runId===id&&t.phase.kind==='cancelled');
    },running.phase.runId,{timeout:15000});
    release();
    assert.equal(downloads,0);
    await workspace.close();await cancelPop.close();await cancelPage.close();
    console.log('✓ Workspace cancellation fences the exact AI run and rejects stale cancellation');
  }finally{release();}
}finally{await ctx.close();cleanup();}
