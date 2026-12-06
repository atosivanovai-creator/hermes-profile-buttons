'use strict';
const assert=require('node:assert/strict');
const {run,idle}=require('./fixture.cjs');
(async()=>{
 for (const [width,height] of [[1440,900],[390,844]]) {
  await run(async({page})=>{
   let requests=0;
   await page.route(u=>u.pathname==='/api/profile/switch',async r=>{requests++;return r.fulfill({status:503,json:{error:'QA: profile service unavailable'}});});
   await page.locator('#msg').fill('QA draft remains in source');
   await page.locator('.hpb-button[data-profile=alpha]').click();
   await idle(page);
   const st=await page.evaluate(async()=>({active:S.activeProfile,owner:S.session?.profile,sid:S.session?.session_id,server:(await api('/api/profiles')).active,inert:document.getElementById('composerBox').inert,draft:document.getElementById('msg').value}));
   assert.deepEqual(st,{active:'default',owner:'default',sid:'main_recent',server:'default',inert:false,draft:'QA draft remains in source'});
   assert.equal(requests,1); console.log('PASS ordinary native switch failure',width);
  },{device:{viewport:{width,height}}});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
