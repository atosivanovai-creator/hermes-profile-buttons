'use strict';
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {run,idle}=require('./fixture.cjs');
const shot=async(page,name)=>{if(process.env.HPB_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.HPB_SCREENSHOT_DIR,name+'.png')});};
const match=sid=>u=>u.pathname==='/api/session'&&u.searchParams.get('session_id')===sid&&u.searchParams.get('messages')==='1';
const mode=process.env.HPB_FINAL_CASE;
(async()=>{
 if(!mode||mode==='tab')await run(async({page})=>{
  await page.setViewportSize({width:665,height:820});
  await page.locator('.hpb-configure').focus();await page.keyboard.press('Shift+Tab');
  const focused=await page.evaluate(()=>({tag:document.activeElement.tagName,cls:document.activeElement.className,id:document.activeElement.id}));
  console.log('backward Tab before gear',JSON.stringify(focused));
  assert.ok(!focused.cls.includes('hpb-list'),'scrolling div must never be an unnamed Tab stop');
  await page.locator('.hpb-button').first().focus();await page.keyboard.press('ArrowRight');
  const key=await page.evaluate(()=>document.activeElement.dataset.profile);await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.profile),key);
  await shot(page,'firefox-toolbar-tab-order');
  console.log('PASS final polish tab stop and roving focus');
 });
 if(!mode||mode==='wait')await run(async({page})=>{
  let enter,release;const entered=new Promise(r=>{enter=r;}),held=new Promise(r=>{release=r;});
  await page.route(match('alpha_recent'),async r=>{enter();await held;return r.continue();});
  await page.locator('#msg').fill('QA source draft for long wait');
  try{
   await page.locator('.hpb-button[data-profile=alpha]').click();await entered;
   await page.locator('#hpb-recovery').waitFor({state:'visible',timeout:8500});
   assert.match(await page.locator('#hpb-recovery').textContent(),/Still opening.*alpha.*Choose another conversation or start a new chat/);
   assert.equal(await page.locator('#composerBox').evaluate(e=>e.inert),true);
   assert.equal(await page.locator('.hpb-button[data-profile=default]').isEnabled(),true);
   await shot(page,'long-wait-note');
   // Real elapsed time, not an accelerated fixture clock. No old response yet.
   await page.locator('.hpb-button[data-profile=default]').click();await idle(page);
   assert.equal(await page.evaluate(()=>S.session.session_id),'main_recent');
   assert.equal(await page.locator('#msg').inputValue(),'QA source draft for long wait');
   assert.equal(await page.locator('#composerBox').evaluate(e=>e.inert),false);
   assert.equal(await page.locator('#hpb-recovery').isVisible(),false);
   console.log('PASS final polish long wait note; source pill leaves held load');
  }finally{release();}
 });
 if(!mode||mode==='dim')await run(async({page})=>{
  // Disable reduced motion in this context so the visual timing is exercised.
  await page.emulateMedia({reducedMotion:'no-preference'});
  let enter,release;const entered=new Promise(r=>{enter=r;}),held=new Promise(r=>{release=r;});
  await page.route(match('alpha_recent'),async r=>{enter();await held;return r.continue();});
  try{
   await page.locator('.hpb-button[data-profile=alpha]').click();await entered;
   const css=await page.locator('#composerBox').evaluate(e=>({delay:getComputedStyle(e).transitionDelay,duration:getComputedStyle(e).transitionDuration}));
   assert.deepEqual(css,{delay:'0.5s',duration:'0.15s'});
   await page.waitForTimeout(800);assert.equal(await page.locator('#composerBox').evaluate(e=>Number(getComputedStyle(e).opacity)),.62);
  }finally{release();}
  await idle(page);assert.equal(await page.locator('#composerBox').evaluate(e=>Number(getComputedStyle(e).opacity)),1);
  console.log('PASS final polish dim delay/fade and immediate release');
 });
})().catch(e=>{console.error(e);process.exitCode=1;});
