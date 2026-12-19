import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {optionsUrl} from './harness.mjs';

// Compare the saved provider payload with the exact same recording
// exported through the installed workspace. No additional product requests.
export async function assertWorkspaceCollection(ctx,market,expected){
  const workspace=await ctx.newPage();
  try{
    await workspace.goto(optionsUrl+'#collections');
    const panel=workspace.locator('.collection-exports');
    await panel.getByRole('combobox',{name:'Коллекция',exact:true}).selectOption('full:'+market);
    await panel.getByRole('button',{name:'Подготовить JSON',exact:true}).click();
    const link=panel.locator('a[download]');
    await link.waitFor({timeout:15000});
    const saving=workspace.waitForEvent('download',{timeout:15000});saving.catch(()=>{});
    await link.click();
    const result=JSON.parse(await readFile(await (await saving).path(),'utf8'));
    // A dated display conversion belongs to the downloaded snapshot only; it
    // is not written back into the authoritative stored product rows.
    const storedRows=rows=>rows.map(({priceInRUBIndicative,...row})=>row);
    assert.deepEqual(result.products,storedRows(expected.products),market+' source products must survive workspace export');
    assert.ok(!result.products.some(row=>Object.hasOwn(row,'priceInRUBIndicative')),market+' workspace data must not acquire transient FX values');
    assert.deepEqual(result.sellers,expected.sellers,market+' sellers must survive workspace export');
    assert.deepEqual(result.collection,expected.collection,market+' collection coverage must remain unchanged');
    assert.deepEqual(result.qualityCoverage,expected.qualityCoverage,market+' field quality coverage must remain unchanged');
    if(market==='ozon'){
      assert.deepEqual(result.coverage,expected.coverage,'Ozon field coverage must remain unchanged');
      assert.deepEqual(result.consistency,expected.consistency,'Ozon cross-variant audit must remain unchanged');
    }
    if(market==='ali')assert.deepEqual(result.sellerMissingFields,expected.sellerMissingFields,'AliExpress seller coverage must remain unchanged');
    if(market==='ozon'){
      await panel.getByRole('button',{name:'Подготовить MD',exact:true}).click();
      await link.waitFor({timeout:15000});
      assert.match(await link.getAttribute('download'),/\.md$/);
    }
  }finally{await workspace.close();}
}
