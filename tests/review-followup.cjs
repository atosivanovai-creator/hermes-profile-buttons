'use strict';
const assert = require('node:assert/strict');
const {run, idle} = require('./fixture.cjs');
const session = (sid, messages) => u => u.pathname==='/api/session' && u.searchParams.get('session_id')===sid && (messages===undefined || u.searchParams.get('messages')===messages);
const fail = r => r.fulfill({status:503,json:{error:'QA temporary service unavailable'}});
const row = (page,sid) => page.locator(`.session-open-control[data-sid="${sid}"]:visible`).first();
const profile = (page,name) => page.locator(`.hpb-button[data-profile="${name}"]`);
const state = page => page.evaluate(()=>({active:S.activeProfile,sid:S.session?.session_id,owner:S.session?.profile,loading:_loadingSessionId,locked:document.querySelector('#composerBox').inert,note:!document.querySelector('#hpb-recovery').hidden,transcript:!!document.querySelector('#msgInner').textContent.match(/Isolated test: /)}));
function gate(){let enter,release;const started=new Promise(r=>{enter=r;});const held=new Promise(r=>{release=r;});return {enter,release,held,async wait(){let timer;try{await Promise.race([started,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Fixture request did not reach barrier')),8000);})]);}finally{clearTimeout(timer);}}};}
async function recovery(page, mismatch=false){
  await page.route(session('alpha_recent'),fail);
  await page.route(session('alpha_older'),fail);
  if(mismatch) await page.route('**/api/profile/switch',r=>r.request().postDataJSON().name==='default'?fail(r):r.continue());
  else await page.route(session('main_recent','1'),fail);
  await profile(page,'alpha').click();
  await idle(page);
  await page.locator('#hpb-recovery').waitFor();
  const s=await state(page);
  assert.equal(s.active,mismatch?'alpha':'default');assert.equal(s.sid,'main_recent');assert.ok(s.locked&&s.note);
  await page.unrouteAll({behavior:'wait'});
}
async function retry(page,sid){
  let reads=0;
  await page.route(session(sid,'1'),r=>{reads++;return r.continue();});
  await row(page,sid).click();
  // The same-row operation may complete without a request; wait for the
  // real ready state and keep the observed request count for the diagnosis.
  try{await page.waitForFunction(id=>S.session?.session_id===id && !_loadingSessionId && !document.querySelector('#composerBox').inert && document.querySelector('#msgInner').textContent.includes('Isolated test: '+id),sid,{timeout:3500});}
  catch(e){console.log('retry observation',JSON.stringify({...await state(page),reads}));throw e;}
  assert.ok(reads>0);
  assert.equal((await state(page)).note,false);
  const previous=reads;
  await row(page,sid).click();await idle(page);
  assert.equal(reads,previous,'healthy same-chat selection remains native no-op');
}
const scenarios={
  async 'second-failure'({page}){
    await recovery(page);
    const request=session('main_older','1');
    await page.route(request,fail);
    await row(page,'main_older').click();
    await page.waitForFunction(()=>S.session?.session_id==='main_older' && !_loadingSessionId && document.querySelector('#msgInner').textContent.includes('Failed to load messages'));
    assert.equal((await state(page)).locked,true);
    await page.unroute(request,fail);
    await retry(page,'main_older');
  },
  async 'mismatched-retry'({page}){
    await recovery(page,true);
    await page.getByText(/Show \d+ from other profiles/).click();
    await row(page,'main_recent').waitFor();
    await retry(page,'main_recent');
    assert.equal((await state(page)).active,'default');
    assert.equal(await page.evaluate(async()=> (await api('/api/profile/active')).name),'default');
  },
  async 'overlapping-create'({page}){
    await recovery(page);
    const create=gate(), load=gate();let createdSid;
    await page.route('**/api/session/new',async r=>{const response=await r.fetch();const json=await response.json();assert.ok(response.ok());createdSid=json.session.session_id;create.enter();await create.held;await r.fulfill({response});});
    await page.route(session('main_older','1'),async r=>{load.enter();await load.held;await r.continue();});
    try{
      await page.locator('#btnNewChat:visible, #btnTitlebarNewChat:visible').first().click();await create.wait();
      await row(page,'main_older').click();await load.wait();
      create.release();
      await page.waitForFunction(id=>S.session?.session_id===id&&!_newSessionInFlight,createdSid);
    }finally{create.release();load.release();}
    await page.waitForFunction(()=>!_loadingSessionId&&!_newSessionInFlight);
    await page.waitForTimeout(250);
    console.log('create observation',JSON.stringify(await state(page)));
    assert.equal((await state(page)).sid,createdSid);
    assert.equal((await state(page)).locked,false,'successfully created native chat must accept input');
    assert.equal((await state(page)).note,false);
    await page.locator('#msg').fill('QA new chat draft');
    assert.equal(await page.locator('#msg').inputValue(),'QA new chat draft');
  },
  async 'hidden-source'({page}){
    // Simulate a normal visibility setting from the profile roster, not a
    // profile authorization change. The active source is already available.
    await page.route(u=>u.pathname==='/api/profiles',async r=>{const response=await r.fetch();const json=await response.json();const src=json.profiles.find(p=>p.name==='default');assert.ok(src);src.visible=false;await r.fulfill({response,json});});
    await page.locator('.hpb-configure').click();
    await page.locator('#hpb-config-dialog input[data-profile=alpha]').waitFor();
    await page.locator('#hpb-config-dialog [data-action=cancel]').click();
    await page.locator('#hpb-config-dialog').waitFor({state:'detached'});
    assert.equal(await profile(page,'default').count(),1);
    const before=await page.locator('.hpb-button').evaluateAll(nodes=>nodes.map(n=>n.dataset.profile));
    const held=gate();await page.route(session('alpha_recent','1'),async r=>{held.enter();await held.held;await r.continue();});
    let mid;
    try{await profile(page,'alpha').click();await held.wait();await page.waitForTimeout(400);mid=await page.locator('.hpb-button').evaluateAll(nodes=>nodes.map(n=>n.dataset.profile));console.log('hidden source roster',JSON.stringify({before,mid}));}
    finally{held.release();}
    await idle(page);
    assert.deepEqual(mid,before,'source pill remains in the row while it is the pressed profile');
    assert.equal(await profile(page,'default').count(),0,'hidden source leaves row after completed switch');
  },
  async 'tab-fade'({page}){
    await page.setViewportSize({width:665,height:820});
    await page.locator('.hpb-button').first().focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const key=await page.evaluate(()=>document.activeElement.dataset.profile);
    assert.ok(key);
    await page.keyboard.press('Tab');
    const placement=await page.locator('.hpb-list').evaluate((list,key)=>{
      const b=[...list.children].find(x=>x.dataset.profile===key);list.scrollLeft=0;
      list.scrollLeft=b.getBoundingClientRect().left-list.getBoundingClientRect().left-7;
      return {scroll:list.scrollLeft,max:list.scrollWidth-list.clientWidth};
    },key);
    assert.ok(placement.scroll>0&&placement.scroll<placement.max);
    await page.keyboard.press('Shift+Tab');
    const observed=await page.locator('.hpb-list').evaluate(async list=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const b=document.activeElement;const l=list.getBoundingClientRect(),x=b.getBoundingClientRect();return {key:b.dataset.profile,start:x.left-l.left,end:l.right-x.right,fade:parseFloat(getComputedStyle(list).getPropertyValue('--hpb-fade-start')),focus:b.matches(':focus-visible')};});
    console.log('Tab return',JSON.stringify(observed));
    assert.equal(observed.key,key); assert.equal(observed.focus,true);
    assert.ok(observed.start>=observed.fade-1,'focused control and outline must not lie under the overflow fade');
  }
};
(async()=>{const mode=process.env.HPB_FOLLOWUP_CASE;assert.ok(!mode||mode in scenarios);for(const [name,scenario] of Object.entries(scenarios)){if(mode&&name!==mode)continue;await run(scenario);console.log('PASS follow-up',name);}})().catch(e=>{console.error(e);process.exitCode=1;});
