'use strict';
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {run,idle}=require('./fixture.cjs');
const state=page=>page.evaluate(()=>({row:document.getElementById('hermes-profile-buttons').getBoundingClientRect().y,box:document.getElementById('composerBox').getBoundingClientRect().y,width:document.getElementById('composerBox').getBoundingClientRect().width,note:document.getElementById('hpb-recovery').getBoundingClientRect().width,height:document.documentElement.scrollHeight}));
(async()=>{
 for(const [width,height] of [[1440,900],[820,1180],[390,844]]){
  await run(async({page})=>{
   let release,enter;const held=new Promise(r=>release=r),entered=new Promise(r=>enter=r);let requests=0;
   await page.route(u=>u.pathname==='/api/profile/switch',async r=>{requests++;enter();await held;return r.continue();});
   try {
    await page.locator('.hpb-button[data-profile=alpha]').click();await entered;
    const before=await state(page);
    await page.locator('#hpb-recovery').waitFor({state:'visible',timeout:9000});
    const during=await state(page); assert.equal(during.row,before.row);assert.equal(during.box,before.box);assert.equal(during.height,before.height);assert.ok(during.note<=during.width+1);
    assert.match(await page.locator('#hpb-recovery').textContent(),/Please wait for WebUI to finish/);
    assert.equal(await page.locator('.hpb-button[data-profile=default]').isEnabled(),false);
    assert.equal(await page.locator('#composerBox').evaluate(e=>e.inert),true);
    if(process.env.HPB_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.HPB_SCREENSHOT_DIR,`native-wait-${width}.png`)});
    release();await idle(page);
    const ready=await page.evaluate(async()=>({active:S.activeProfile,owner:S.session?.profile,server:(await api('/api/profiles')).active,inert:document.getElementById('composerBox').inert}));
    assert.deepEqual(ready,{active:'alpha',owner:'alpha',server:'alpha',inert:false});assert.equal(requests,1);assert.equal(await page.locator('#hpb-recovery').isVisible(),false);
    console.log('PASS ordinary slow native switch',JSON.stringify({width,displacement:during.row-before.row,composer:during.box-before.box,note:during.note,composerWidth:during.width}));
   }finally{release();}
  },{device:{viewport:{width,height}}});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
