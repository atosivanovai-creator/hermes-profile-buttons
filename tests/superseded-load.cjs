'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {run} = require('./fixture.cjs');
const control = process.env.HPB_NATIVE_CONTROL === '1';
const mode = process.env.HPB_SUPERSEDED_CASE;
const source = 'QA draft belonging to the source chat';
const destination = 'QA separate destination draft';
const sid = 'alpha_older';
const matches = (u,id) => u.pathname === '/api/session' && u.searchParams.get('session_id') === id && u.searchParams.get('messages') === '1';
function gate() {
  let enter, release;
  const entered = new Promise(resolve => {enter=resolve;});
  const held = new Promise(resolve => {release=resolve;});
  return {enter, release, held, async wait() {
    let timer;
    try {await Promise.race([entered,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Transcript request did not reach the barrier')),8000);})]);}
    finally {clearTimeout(timer);}
  }};
}
const snap = page => page.evaluate(() => {
  const box=document.querySelector('#composerBox'), msg=document.querySelector('#msg');
  return {sid:S.session?.session_id,profile:S.activeProfile,loading:_loadingSessionId,
    pending:document.querySelector('#hermes-profile-buttons')?.getAttribute('aria-busy'),
    locked:box.inert,opacity:Number(getComputedStyle(box).opacity),text:msg.value,
    textVisible:getComputedStyle(msg).visibility!=='hidden',note:!!document.querySelector('#hpb-recovery:not([hidden])'),
    transcript:document.querySelector('#msgInner').textContent};
});
async function scenario(fail, settleFirst = false) {
  await run(async ({page,context,root}) => {
    const seed=await context.browser().newContext();
    const {scratch}=JSON.parse(readFileSync(process.argv[2]));
    try {
      assert.ok((await seed.request.post(new URL('api/profile/switch',root).href,{data:{name:'alpha'}})).ok());
      assert.ok((await seed.request.post(new URL('api/session/draft',root).href,{data:{session_id:sid,text:destination,files:[]}})).ok());
    } finally {await seed.close();}
    if(control) {
      // Ordinary native navigation, already in the destination profile.
      await page.getByText(/Show \d+ from other profiles/).click();
      await page.locator('[data-sid="alpha_recent"]').first().click();
      await page.waitForFunction(()=>S.activeProfile==='alpha' && S.session?.session_id==='alpha_recent' && !_loadingSessionId);
    } else await page.evaluate(()=>hermesExt.storage.forExtension('profile-buttons').set('lastSession:alpha','alpha_recent'));
    await page.locator('#msg').fill(source);
    const first=gate(), second=gate();
    const writes=[];
    let sendRequests=0;
    await page.route('**/api/chat/start',route=>{sendRequests++;return route.abort();});
    let reads=0;
    await page.route('**/api/session/draft',route=>{if(route.request().method()==='POST') writes.push(route.request().postDataJSON());return route.continue();});
    if(!control) await page.route(u=>matches(u,'alpha_recent'),async route=>{first.enter();await first.held;await route.continue();});
    const target=u=>matches(u,sid);
    const handler=async route=>{
      reads++;
      if(reads===1){second.enter();await second.held;if(fail)return route.fulfill({status:500,json:{error:'QA temporary transcript failure'}});}
      return route.continue();
    };
    await page.route(target,handler);
    let during;
    try {
      if(!control){await page.locator('.hpb-button[data-profile=alpha]').click();await first.wait();}
      await page.locator(`[data-sid="${sid}"]`).first().click();
      await second.wait();
      if(!settleFirst){
        const finished = !control ? page.waitForResponse(r=>matches(new URL(r.url()),'alpha_recent')) : null;
        first.release();
        if(finished) await (await finished).finished();
      }
      await page.waitForFunction(()=>S.session?.session_id==='alpha_older' && !!_loadingSessionId);
      // Wait past the UI's intended pending-cue delay, while the transcript is held.
      await page.waitForTimeout(550);
      during=await snap(page);
      console.log('pending',JSON.stringify(during));
      if(!control){
        // Real pointer/keyboard input against the fixture only, with all
        // chat-start requests intercepted before reaching the server.
        const box=await page.locator('#msg').boundingBox();
        const send=await page.locator('#btnSend').boundingBox();
        assert.ok(box && send);
        await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
        await page.keyboard.type('QA premature typing');
        await page.keyboard.press('Enter');
        await page.mouse.click(send.x+send.width/2,send.y+send.height/2);
        assert.equal((await snap(page)).text,during.text);
        assert.equal(sendRequests,0,'pending handoff must not admit Send or Enter');
      }
      if(settleFirst){
        second.release();
        await page.waitForFunction(()=>!_loadingSessionId);
        await page.waitForTimeout(150);
        assert.equal((await snap(page)).locked,fail,'replacement readiness, not the obsolete Promise, owns the lock');
        if(!fail){assert.equal((await snap(page)).text,destination);assert.equal((await snap(page)).pending,'false');}
      }
    } finally {first.release();second.release();}
    await page.waitForFunction(()=>!_loadingSessionId && !document.querySelector('.hpb-button.hpb-pending'));
    await page.waitForFunction(()=>document.querySelector('#msgInner').textContent.includes('Isolated test: alpha_older') || document.querySelector('#msgInner').textContent.includes('Failed to load messages'));
    await page.waitForTimeout(150);
    const end=await snap(page);console.log('settled',JSON.stringify(end));
    assert.equal(during.sid,sid);assert.equal(end.sid,sid);assert.equal(end.profile,'alpha');
    if(control){
      assert.equal(during.locked,false,'control: native composer remains unlocked');
      assert.equal(end.locked,false,'control: native failure does not add a lock');
      assert.match(end.transcript,fail?/Failed to load messages/:/Isolated test: alpha_older/);
      console.log('Native control observed ordinary host behavior');
      return;
    }
    assert.equal(during.locked,true,'extension must keep the superseding transcript pending lock');
    assert.ok(during.opacity<.9,'the superseding lock must be visible without moving the composer');
    assert.ok(during.text!==source || !during.textVisible,'source draft must not be visible in the superseding chat');
    assert.equal(JSON.parse(readFileSync(join(scratch,'state/sessions/.drafts/main_recent.json'))).text,source);
    assert.ok(!writes.some(w=>w.session_id==='alpha_recent'&&w.text===source),'source draft must not be copied to an intermediate chat');
    if(fail){
      assert.equal(end.locked,true,'failed superseding load must keep the input locked');
      assert.equal(end.note,true);assert.match(end.transcript,/Failed to load messages/);
      assert.ok(end.text!==source || !end.textVisible);
      if(process.env.HPB_SCREENSHOT_DIR) await page.screenshot({path:join(process.env.HPB_SCREENSHOT_DIR,'superseded-load-failed.png')});
      await page.locator(`[data-sid="${sid}"]`).first().click();
      await page.waitForFunction(()=>!_loadingSessionId && !document.querySelector('#composerBox').inert && document.querySelector('#msgInner').textContent.includes('Isolated test: alpha_older'));
      assert.equal(reads,2,'reselect must really reload the failed conversation');
    }
    const restored=await snap(page); assert.equal(restored.locked,false); assert.equal(restored.note,false);assert.equal(restored.text,destination);assert.equal(restored.textVisible,true);
    assert.equal(JSON.parse(readFileSync(join(scratch,'state/sessions/.drafts',`${sid}.json`))).text,destination);
    assert.equal(sendRequests,0);
    console.log('PASS superseding chat',fail?'failure/reselect':'success',settleFirst?'newer load settles first':'original switch settles first','(0 chat/start requests)');
  },{nativeOnly:control});
}
(async()=>{
  assert.ok(!mode||['failure','success'].includes(mode));
  for(const fail of mode?[mode==='failure']:[true,false]){
    await scenario(fail);
    if(!control&&!mode) await scenario(fail,true);
  }
})().catch(e=>{console.error(e);process.exitCode=1;});