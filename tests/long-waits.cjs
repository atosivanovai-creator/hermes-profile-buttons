'use strict';
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {run,idle}=require('./fixture.cjs');
const cases=['roster','profile','profile-cookie','newchat','newchat-created','other-profile','restore-failed'];
const only=process.env.HPB_LONG_WAIT_CASE;
const barrier=()=>{let entered,release;const reached=new Promise(r=>{entered=r;}),held=new Promise(r=>{release=r;});return {entered,release,held,wait:()=>Promise.race([reached,new Promise((_,reject)=>setTimeout(()=>reject(Error('barrier not reached')),8000))])};};
async function scenario(mode){
 await run(async({page,context,root})=>{
  const gate=barrier(), source='QA original long-wait draft';let captured=false,response,creates=0,sends=0,aborts=0;
  const profileURLs=u=>u.pathname==='/api/profiles';
  const create=['newchat','newchat-created','other-profile'].includes(mode), target=create?'beta':'alpha';
  const route=async r=>{
   if(captured)return r.continue();captured=true;
   if(mode==='profile-cookie'||mode==='newchat-created')response=await r.fetch();
   gate.entered();await gate.held;
   try{if(response)await r.fulfill({response});else await r.continue();}catch(e){if(!aborts)throw e;}
  };
  page.on('requestfailed',r=>{if(r.url().includes('/api/profile/switch')||r.url().includes('/api/session/new'))aborts++;});
  if(mode==='roster')await page.route(u=>u.pathname==='/api/sessions'&&u.searchParams.get('all_profiles')==='1',route);
  else if(create)await page.route('**/api/session/new',async r=>{creates++;return route(r);});
  else await page.route('**/api/profile/switch',async r=>{if(r.request().postDataJSON().name===target)return route(r);return r.continue();});
  await page.route('**/api/chat/start',r=>{sends++;return r.abort();});
  const snap=()=>page.evaluate(()=>({profile:S.activeProfile,sid:S.session?.session_id,locked:document.getElementById('composerBox').inert,text:document.getElementById('msg').value,
   note:!document.getElementById('hpb-recovery').hidden,busy:document.getElementById('hermes-profile-buttons').getAttribute('aria-busy'),
   sourceEnabled:!document.querySelector('.hpb-button[data-profile=default]').disabled,pressed:document.querySelector('.hpb-button[aria-pressed=true]')?.dataset.profile,loading:_loadingSessionId,creating:!!_newSessionInFlight}));
  await page.locator('#msg').fill(source);
  try{
   await page.locator(`.hpb-button[data-profile=${target}]`).click();await gate.wait();
   await page.locator('#hpb-recovery').waitFor({state:'visible',timeout:8500});
   const before=await snap();assert.equal(before.locked,true);assert.equal(before.sourceEnabled,true,'source enabled after five seconds in every claimed phase');
   if(mode==='profile-cookie'){const active=await context.request.get(new URL('api/profile/active',root).href);assert.ok(active.ok());assert.equal((await active.json()).name,'alpha','cookie already accepted before native body completes');}
   console.log('long-wait ready',mode,JSON.stringify(before));
   if(process.env.HPB_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.HPB_SCREENSHOT_DIR,`longwait-${mode}-pending.png`)});
   if(mode==='restore-failed')await page.route(profileURLs,r=>r.fulfill({status:503,json:{error:'QA authoritative profile unavailable'}}));
   const next=mode==='other-profile'?'alpha':'default';
   await page.locator(`.hpb-button[data-profile=${next}]`).click();
   if(mode==='restore-failed'){
    await page.waitForFunction(()=>document.getElementById('hermes-profile-buttons').getAttribute('aria-busy')==='false');
    const failed=await snap();assert.equal(failed.locked,true);assert.equal(failed.note,true);assert.equal(sends,0);
    await page.unroute(profileURLs);
    // Use the ordinary native sidebar retry, not an extension-only recovery API.
    await page.locator('.session-open-control[data-sid=main_recent]:visible').first().click();
    await page.waitForFunction(()=>!document.getElementById('composerBox').inert);
   }else{
    await page.waitForFunction(name=>!document.getElementById('composerBox').inert&&S.activeProfile===name&&document.getElementById('hermes-profile-buttons').getAttribute('aria-busy')==='false',next);
   }
   const returned=await snap();assert.equal(returned.profile,next);assert.equal(returned.pressed,next);assert.equal(returned.sourceEnabled,true);assert.equal(returned.text,next==='default'?source:'');
   const server=await context.request.get(new URL('api/profile/active',root).href);assert.ok(server.ok());assert.equal((await server.json()).name,next,'browser cookie and native UI agree before input');
   await page.locator('#msg').fill('QA usable after cancellation');
   if(process.env.HPB_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.HPB_SCREENSHOT_DIR,`longwait-${mode}-returned.png`)});
   // The old barrier is STILL held at this point; only now let it respond.
   gate.release();await page.waitForTimeout(300);
   const late=await snap();assert.equal(late.profile,next);assert.equal(late.sid,returned.sid);assert.equal(late.text,'QA usable after cancellation');assert.equal(late.locked,false);
   const active=await context.request.get(new URL('api/profile/active',root).href);assert.equal((await active.json()).name,next);
   assert.equal(sends,0);assert.equal(await page.locator('#toast.show').filter({hasText:'profile-buttons:cancelled'}).count(),0,'intentional cancellation must not leave a visible error toast');
   if(create)assert.equal(creates,1,'cancellation does not create compensation chats');
   if(mode!=='roster')assert.ok(aborts>0,'owned mutating request is actually aborted');
   console.log('PASS long-waits',mode,JSON.stringify({returned,aborts,creates,sends,lateStable:true}));
   // The restored source remains a normal working chat after cancellation.
   await page.locator('.hpb-button[data-profile=delta]').click();await idle(page);
   assert.equal(await page.evaluate(()=>S.activeProfile),'delta');
  }finally{gate.release();}
 });
}
(async()=>{assert.ok(!only||cases.includes(only));for(const mode of only?[only]:cases)await scenario(mode);})().catch(e=>{console.error(e);process.exitCode=1;});
