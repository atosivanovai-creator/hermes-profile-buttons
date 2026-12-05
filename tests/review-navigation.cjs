'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {run, idle} = require('./fixture.cjs');
const isSession = (u, sid, messages) => u.pathname === '/api/session' && u.searchParams.get('session_id') === sid && u.searchParams.get('messages') === messages;
const cases = ['draft', 'late-rollback', 'late-rollback-new-in-flight', 'rollback-loading', 'empty-destination'];
const failure = route => route.fulfill({status:500,json:{error:'QA fixture: transcript unavailable'}});
const snapshot = page => page.evaluate(() => ({
  sid:S.session?.session_id, owner:S.session?.profile, active:S.activeProfile, loading:_loadingSessionId,
  text:document.querySelector('#msg').value, focused:document.activeElement?.id,
  transcript:document.querySelector('#msgInner').textContent,
  locked:document.querySelector('#composerBox').inert, notice:!document.querySelector('#hpb-recovery').hidden,
}));
function barrier() {
  let entered, release;
  const reached = new Promise(resolve => { entered=resolve; });
  const held = new Promise(resolve => { release=resolve; });
  return {entered, release, held, async wait() {
    let timer;
    try { await Promise.race([reached,new Promise((_,reject) => {timer=setTimeout(() => reject(Error('Expected request did not reach barrier')),8000);})]); }
    finally { clearTimeout(timer); }
  }};
}
async function scenario(mode) {
  await run(async ({page, context, root}) => {
    const source = `source draft for ${mode}`;
    const target = 'pre-existing target draft';
    const {scratch} = JSON.parse(readFileSync(process.argv[2]));
    const writes = [];
    const draftPath = sid => join(scratch,'state','sessions','.drafts',`${sid}.json`);
    let creates = 0;
    let sends = 0;
    const newChatGate = mode === 'late-rollback-new-in-flight' ? barrier() : null;
    if (mode === 'draft') {
      // Seed a genuine draft under the proper profile in a separate cookie jar.
      const seed = await context.browser().newContext();
      try {
        assert.ok((await seed.request.post(new URL('api/profile/switch',root).href,{data:{name:'alpha'}})).ok());
        assert.ok((await seed.request.post(new URL('api/session/draft',root).href,{data:{session_id:'alpha_recent',text:target,files:[]}})).ok());
      } finally { await seed.close(); }
    } else await page.route(u => u.pathname === '/api/sessions', async route => {
      const response=await route.fetch();
      const json=await response.json();
      json.sessions=json.sessions.filter(row => row.session_id!=='alpha_older');
      await route.fulfill({response,json});
    });
    await page.route(u => isSession(u,'alpha_recent','1'), failure);
    await page.route('**/api/session/draft', async route => {
      if (route.request().method()==='POST') writes.push(route.request().postDataJSON());
      await route.continue();
    });
    await page.route('**/api/session/new', async route => {
      creates++;
      if (!newChatGate) return route.continue();
      const response=await route.fetch();
      newChatGate.entered();
      await newChatGate.held;
      await route.fulfill({response});
    });
    await page.route('**/api/chat/start', route => { sends++; return route.fulfill({status:503,json:{error:'No sends permitted by QA fixture'}}); });
    await page.evaluate(() => hermesExt.storage.forExtension('profile-buttons').set('lastSession:alpha','alpha_recent'));
    await page.locator('#msg').fill(source);
    const destination = page.locator(`.hpb-button[data-profile=${mode === 'empty-destination' ? 'beta' : 'alpha'}]`);
    if (mode === 'draft') {
      await destination.click();
      await idle(page);
      const end=await snapshot(page);
      assert.equal(end.sid,'alpha_older');
      assert.match(end.transcript,/Isolated test: alpha_older/);
      assert.equal(end.text,'');
      assert.equal(creates,0);
      assert.equal(JSON.parse(readFileSync(draftPath('main_recent'))).text,source);
      assert.equal(JSON.parse(readFileSync(draftPath('alpha_recent'))).text,target,'fallback must not overwrite the failed target draft');
      assert.ok(!writes.some(w => w.session_id==='alpha_recent'),'unloaded chat has no draft to flush');
    } else if (mode.startsWith('late-rollback')) {
      const gate=barrier();
      await page.route('**/api/profile/switch', async route => {
        if (route.request().postDataJSON().name==='default') { gate.entered(); await gate.held; }
        await route.continue();
      });
      let newer;
      try {
        await destination.click();
        await gate.wait();
        await page.locator('#btnNewChat:visible, #btnTitlebarNewChat:visible').first().click();
        if (newChatGate) {
          await newChatGate.wait();
          gate.release();
          await page.waitForFunction(() => S.activeProfile==='default');
          newChatGate.release();
        }
        await page.waitForFunction(() => S.session?.profile==='alpha' && S.session.session_id!=='alpha_recent' && !_newSessionInFlight);
        newer=await snapshot(page);
      } finally { gate.release(); newChatGate?.release(); }
      await idle(page);
      const end=await snapshot(page);
      assert.equal(end.sid,newer.sid);
      assert.equal(end.active,'alpha','late rollback must not strand the newer chat under the wrong active profile');
      assert.equal(await page.evaluate(async () => (await api('/api/profile/active')).name),'alpha');
      assert.equal(end.locked,false);
      assert.equal(end.notice,false);
      assert.equal(creates,1);
      assert.equal(end.text,'','new native chat must not inherit another profile\'s draft');
    } else if (mode === 'rollback-loading') {
      const gate=barrier();
      await page.route(u => isSession(u,'main_recent','1'), async route => { gate.entered(); await gate.held; await route.continue(); });
      let during;
      try {
        await destination.click();
        await gate.wait();
        await page.evaluate(async () => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          document.querySelector('#msg').focus();
        });
        await page.keyboard.insertText(' premature typing');
        await page.keyboard.press('Enter');
        const send=await page.locator('#btnSend').boundingBox();
        if (send) await page.mouse.click(send.x+send.width/2,send.y+send.height/2);
        during=await snapshot(page);
      } finally { gate.release(); }
      await idle(page);
      const end=await snapshot(page);
      assert.equal(during.loading,'main_recent');
      assert.equal(during.locked,true,'mounted source metadata is not a loaded transcript');
      assert.notEqual(during.focused,'msg');
      assert.equal(during.notice,false);
      assert.ok(!during.text.includes('premature typing'));
      assert.equal(sends,0);
      assert.equal(creates,0);
      assert.equal(end.sid,'main_recent');
      assert.equal(end.active,'default');
      assert.equal(end.text,source);
      assert.match(end.transcript,/Isolated test: main_recent/);
      assert.equal(end.locked,false);
    } else {
      await destination.click();
      await idle(page);
      const end=await snapshot(page);
      assert.equal(creates,1);
      assert.equal(end.active,'beta');
      assert.equal(end.owner,'beta');
      assert.equal(end.locked,false);
      assert.equal(end.text,'','new destination chat starts without the source draft');
      assert.equal(JSON.parse(readFileSync(draftPath('main_recent'))).text,source);
      // The guard is finished: the new chat can now save its own draft.
      await page.locator('#msg').fill('draft owned by beta');
      await page.locator('.hpb-button[data-profile=default]').click();
      await idle(page);
      assert.equal((await snapshot(page)).text,source);
      assert.equal(JSON.parse(readFileSync(draftPath(end.sid))).text,'draft owned by beta');
    }
    console.log(`review navigation: ${mode} passed`);
  });
}
(async () => {
  const selected=process.env.HPB_REVIEW_NAVIGATION;
  assert.ok(!selected || cases.includes(selected));
  for (const mode of selected ? [selected] : cases) await scenario(mode);
})().catch(err => {console.error(err); process.exitCode=1;});
