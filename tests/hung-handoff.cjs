'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {run, idle} = require('./fixture.cjs');
const mode = process.env.HPB_HUNG_CASE;
const barrier = () => { let enter,release; const entered=new Promise(r=>{enter=r;}); const held=new Promise(r=>{release=r;}); return {enter,release,held,async wait(){let timer;try{await Promise.race([entered,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('request never reached barrier')),8000);})]);}finally{clearTimeout(timer);}}}; };
const messages = sid => u => u.pathname==='/api/session' && u.searchParams.get('session_id')===sid && u.searchParams.get('messages')==='1';
const row = (p,id) => p.locator(`.session-open-control[data-sid="${id}"]:visible`).first();
const pill = (p,name) => p.locator(`.hpb-button[data-profile="${name}"]`);
const snapshot = page => page.evaluate(()=>({sid:S.session?.session_id,profile:S.activeProfile,locked:document.querySelector('#composerBox').inert,
 hidden:document.querySelector('#composerBox').classList.contains('hpb-draft-unverified'),text:document.querySelector('#msg').value,
 busy:document.querySelector('#hermes-profile-buttons').getAttribute('aria-busy'),pending:document.querySelector('.hpb-pending')?.dataset.profile,
 note:document.querySelector('#hpb-recovery').hidden?'':document.querySelector('#hpb-recovery').textContent,
 pressed:document.querySelector('.hpb-button[aria-pressed=true]')?.dataset.profile}));
const screenshot = async(page,name)=>{if(process.env.HPB_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.HPB_SCREENSHOT_DIR,name+'.png')});};
async function scenario(kind,deviceName='desktop'){
 await run(async({page,context,root})=>{
  if(deviceName==='catppuccin-light')await page.evaluate(()=>{_applyTheme('light');_applySkin('catppuccin');});
  const source='QA original source draft',target='QA replacement draft';
  const seed=await context.browser().newContext();
  try{assert.ok((await seed.request.post(new URL('api/profile/switch',root).href,{data:{name:'alpha'}})).ok());assert.ok((await seed.request.post(new URL('api/session/draft',root).href,{data:{session_id:'alpha_older',text:target,files:[]}})).ok());}finally{await seed.close();}
  await page.evaluate(()=>hermesExt.storage.forExtension('profile-buttons').set('lastSession:alpha','alpha_recent'));
  await page.locator('#msg').fill(source);
  const stale=barrier(), replacement=barrier(), third=barrier();
  let staleReleased=false, requests=0, thirdStarted=false, created;
  await page.route('**/api/chat/start',r=>{requests++;return r.abort();});
  await page.route(messages('alpha_recent'),async r=>{stale.enter();await stale.held;return r.fulfill({status:503,json:{error:'QA obsolete load failure'}});});
  await page.route(messages('alpha_older'),async r=>{replacement.enter();await replacement.held;return r.continue();});
  await page.route('**/api/session/new',async r=>{const response=await r.fetch();created=(await response.json()).session.session_id;replacement.enter();await replacement.held;return r.fulfill({response});});
  try{
   await pill(page,'alpha').click();await stale.wait();
   if(kind==='restore')await page.evaluate(()=>{window.__restoreSuppression=_isComposerDraftRestoreSuppressed;_isComposerDraftRestoreSuppressed=()=>true;});
   if(kind==='new-chat') {
    if(!await page.locator('#btnNewChat:visible,#btnTitlebarNewChat:visible').count())await page.locator('#btnHamburger').click();
    await page.locator('#btnNewChat:visible,#btnTitlebarNewChat:visible').first().click();
   }else {
    if(!await row(page,'alpha_older').isVisible())await page.locator('#btnHamburger').click();
    await row(page,'alpha_older').click();
   }
   await replacement.wait();await page.waitForTimeout(800);
   const mid=await snapshot(page);console.log('held replacement',kind,deviceName,JSON.stringify(mid));
   assert.equal(mid.locked,true);assert.equal(mid.hidden,true);assert.equal(mid.pending,'alpha');assert.equal(mid.pressed,'default');
   assert.match(await page.locator('.hpb-status').textContent(),/alpha/);
   await screenshot(page,`hung-${kind}-${deviceName}-pending`);
   const bounds=await page.locator('#msg').boundingBox();await page.mouse.click(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await page.keyboard.type('QA forbidden input');await page.keyboard.press('Enter');
   const send=await page.locator('#btnSend').boundingBox();await page.mouse.click(send.x+send.width/2,send.y+send.height/2);assert.equal(requests,0);
   replacement.release();
   await page.waitForFunction(()=>!_loadingSessionId&&!_newSessionInFlight);
   if(kind==='restore'){
    staleReleased=true;stale.release();
    await page.waitForFunction(()=>document.querySelector('#hermes-profile-buttons').getAttribute('aria-busy')==='false');
   }
   await page.waitForTimeout(200);
   const ready=await snapshot(page);console.log('replacement ready; obsolete request held='+!staleReleased,kind,deviceName,JSON.stringify(ready));
   if(kind==='restore'){
    assert.equal(ready.locked,true,'ordinary load without applied draft stays locked');assert.equal(ready.hidden,true);assert.ok(ready.note);assert.equal(ready.text,source);
    await screenshot(page,`hung-restore-${deviceName}-failed`);
    await page.evaluate(()=>{_isComposerDraftRestoreSuppressed=window.__restoreSuppression;});
    await row(page,'alpha_older').click();await page.waitForFunction(()=>!document.querySelector('#composerBox').inert&&!_loadingSessionId);
    assert.equal((await snapshot(page)).text,target);
    await screenshot(page,`hung-restore-${deviceName}-recovered`);
   }else{
    assert.equal(ready.locked,false,'healthy replacement must unlock BEFORE stale request is released');assert.equal(ready.hidden,false);assert.equal(ready.busy,'false');assert.equal(ready.pressed,'alpha');
    assert.equal(ready.sid,kind==='new-chat'?created:'alpha_older');assert.equal(ready.text,kind==='new-chat'?'':target);
    assert.equal(await pill(page,'default').isEnabled(),true);
    await page.locator('#msg').fill('QA usable replacement draft');
    await screenshot(page,`hung-${kind}-${deviceName}-usable`);
    if(kind==='sidebar'&&deviceName==='desktop'&&process.env.HPB_HUNG_STALL_MS){
     const stall=Number(process.env.HPB_HUNG_STALL_MS);assert.ok(stall>=0&&stall<=30000);await page.waitForTimeout(stall);
     const heldReady=await snapshot(page);assert.equal(staleReleased,false);assert.equal(heldReady.locked,false);assert.equal(heldReady.busy,'false');assert.equal(heldReady.sid,'alpha_older');
     console.log('PASS replacement stays usable with obsolete request held for',stall,'ms');
    }
    // Begin a third transition, then let the obsolete response fail. It may
    // neither roll back the profile nor clear the new pending/draft guard.
    await page.route(messages('main_recent'),async r=>{thirdStarted=true;third.enter();await third.held;return r.continue();});
    await pill(page,'default').click();await third.wait();
    staleReleased=true;stale.release();await page.waitForTimeout(250);
    const next=await snapshot(page);assert.equal(next.locked,true);assert.equal(next.pending,'default');assert.equal(next.busy,'true');assert.equal(next.profile,'default');
    third.release();await idle(page);assert.equal((await snapshot(page)).sid,'main_recent');assert.equal((await snapshot(page)).text,source);
   }
   assert.equal(staleReleased,true);assert.equal(requests,0);assert.equal(thirdStarted,kind!=='restore');
   const {scratch}=JSON.parse(readFileSync(process.argv[2]));assert.equal(JSON.parse(readFileSync(join(scratch,'state/sessions/.drafts/main_recent.json'))).text,source);
   console.log('PASS hung-handoff',kind,deviceName,'pending input protected; replacement receipt releases independently; stale cleanup fenced; chat/start=0');
  }finally{stale.release();replacement.release();third.release();}
 },{device:deviceName==='mobile'?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:deviceName==='tablet'?{viewport:{width:820,height:1180},hasTouch:true}:{}});
}
(async()=>{assert.ok(!mode||['sidebar','new-chat','restore'].includes(mode));for(const kind of mode?[mode]:['sidebar','new-chat','restore']){await scenario(kind);if(!mode)await scenario(kind,kind==='sidebar'?'mobile':kind==='new-chat'?'tablet':'catppuccin-light');}})().catch(e=>{console.error(e);process.exitCode=1;});
