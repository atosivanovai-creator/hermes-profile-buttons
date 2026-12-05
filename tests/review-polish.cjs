'use strict';
const assert = require('node:assert/strict');
const {run, idle} = require('./fixture.cjs');
const modes = ['saved', 'toast', 'copy', 'wheel'];
const saved = 'alpha_recent';
const next = 'alpha_older';
const session = (u, sid, messages) => u.pathname === '/api/session' && u.searchParams.get('session_id') === sid &&
  (messages === undefined || u.searchParams.get('messages') === messages);
const fail = status => route => route.fulfill({status,json:{error:`QA session ${status}`}});
const remembered = page => page.evaluate(() => hermesExt.storage.forExtension('profile-buttons').get('lastSession:alpha',null));
const setSaved = page => page.evaluate(value => hermesExt.storage.forExtension('profile-buttons').set('lastSession:alpha',value), saved);
const profile = (page, name) => page.locator(`.hpb-button[data-profile=${name}]`);
async function switchTo(page, name, sid) {
  await profile(page,name).click();
  await idle(page);
  assert.deepEqual(await page.evaluate(() => [S.activeProfile,S.session?.session_id]),[name,sid]);
}
async function missing(page, sid, status) {
  const match = u => session(u,sid);
  const route = fail(status);
  await page.route(match,route);
  return () => page.unroute(match,route);
}
async function test(mode) {
  await run(async ({page}) => {
    if (mode === 'saved') {
      await setSaved(page);
      // A genuine transcript 500, but the remembered session still exists.
      const match = u => session(u,saved,'1');
      const route = fail(500);
      await page.route(match,route);
      await switchTo(page,'alpha',next);
      assert.equal(await remembered(page),saved,'temporary failure must not replace the remembered chat with its fallback');
      await page.reload();
      await idle(page);
      assert.equal(await page.evaluate(() => S.session?.session_id),next);
      assert.equal(await remembered(page),saved,'booting into the fallback is not a new user choice');
      await switchTo(page,'default','main_recent');
      assert.equal(await remembered(page),saved,'leaving the fallback must not undo the retained preference');
      await page.unroute(match,route);
      await switchTo(page,'alpha',saved);
      assert.equal(await remembered(page),saved,'the first recovered switch should retry the remembered chat');
      await switchTo(page,'default','main_recent');
      const restore = await missing(page,saved,404);
      await switchTo(page,'alpha',next);
      assert.equal(await remembered(page),next,'confirmed not-found must still promote a usable fallback');
      await restore();
    } else if (mode === 'toast' || mode === 'copy') {
      await page.evaluate(() => {
        window.qaToasts=[];
        const native=showToast;
        showToast=(message,duration,type)=>{ window.qaToasts.push({message,duration,type}); return native(message,duration,type); };
      });
      await setSaved(page);
      await missing(page,saved,404);
      await missing(page,next,404);
      if (mode === 'copy') {
        await page.route('**/api/profile/switch', route => route.request().postDataJSON().name==='default' ?
          route.fulfill({status:503,json:{error:'QA rollback refused'}}) : route.continue());
      }
      await profile(page,'alpha').click();
      await idle(page);
      const state=await page.evaluate(() => ({active:S.activeProfile,locked:document.querySelector('#composerBox').inert,
        note:document.querySelector('#hpb-recovery').textContent,toast:document.querySelector('#toast').dataset.toastMessage,
        visible:document.querySelector('#toast').classList.contains('show'), history:window.qaToasts}));
      if(mode==='toast') {
        assert.equal(state.active,'default');
        assert.equal(state.locked,false);
        assert.ok(state.history.some(row=>row.type==='error' && /alpha.*default/i.test(row.message) && row.duration===5000),
          'a recovered switch failure needs an explicit five-second error toast');
      } else {
        assert.equal(state.active,'alpha');
        assert.equal(state.locked,true);
        assert.match(state.note,/Could not open profile alpha.*previous chat.*Choose a conversation or start a new chat.*Active profile: alpha/i);
        assert.ok(!state.history.some(row=>row.type==='error' && /choose a conversation|start a new chat/i.test(row.message)),
          'the persistent recovery note must not be duplicated as an error toast');
        assert.ok(!state.visible || !/QA rollback refused/.test(state.toast), 'dismiss the native rollback error toast that duplicates the recovery notice');
      }
    } else {
      const list=page.locator('.hpb-list');
      await page.setViewportSize({width:665,height:820});
      await list.hover();
      assert.ok(await list.evaluate(el=>el.scrollWidth-el.clientWidth)>60);
      const sid=await page.evaluate(()=>S.session.session_id);
      const ordered=()=>list.locator('button[data-profile]').evaluateAll(nodes=>nodes.map(el=>el.dataset.profile));
      const order=await ordered();
      await page.mouse.wheel(0,100);
      await page.waitForFunction(()=>document.querySelector('.hpb-list').scrollLeft>0,null,{timeout:2500});
      assert.equal(await page.evaluate(()=>S.session.session_id),sid);
      assert.deepEqual(await ordered(),order);
      const edge=await list.evaluate(el=>{
        el.scrollLeft=el.scrollWidth;
        const dispatch=(deltaX,deltaY,ctrlKey=false)=>!el.dispatchEvent(new WheelEvent('wheel',{deltaX,deltaY,ctrlKey,bubbles:true,cancelable:true}));
        const beyond=dispatch(0,90);
        const nativeHorizontal=dispatch(-40,0);
        const zoom=dispatch(0,-90,true);
        return {beyond,nativeHorizontal,zoom};
      });
      assert.deepEqual(edge,{beyond:false,nativeHorizontal:false,zoom:false});
    }
    console.log(`review polish: ${mode} passed`);
  });
}
(async()=>{
  const mode=process.env.HPB_REVIEW_POLISH;
  assert.ok(!mode || modes.includes(mode));
  for(const item of mode ? [mode] : modes) await test(item);
})().catch(err=>{console.error(err);process.exitCode=1;});