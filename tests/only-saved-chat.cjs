'use strict';
const assert = require('node:assert/strict');
const {run, idle} = require('./fixture.cjs');
const saved = 'alpha_recent';
const continuation = 'alpha_older';
const source = 'main_recent';
const session = (u, sid, messages) => u.pathname === '/api/session' &&
  u.searchParams.get('session_id') === sid && (messages === undefined || u.searchParams.get('messages') === messages);
const modes = ['messages', 'continuation'];
const selected = process.env.HPB_SAVED_CHAT_CASE;
assert.ok(!selected || modes.includes(selected));

async function checkFailure({page}, mode) {
  const lookedUp = {eligibleLists:0, failed:0, savedMetadata:0, sourceMessages:0, newChats:0};
  await page.evaluate(sid => {
    if (!hermesExt.storage.forExtension('profile-buttons').set('lastSession:alpha', sid)) throw Error('Could not set test preference');
    window.hpbSourceForced = 0;
    registerHermesSessionOpenHandler((sessionId, snapshot, event) => {
      if (sessionId === 'main_recent' && event.preload && event.opts?.force && event.opts?.profileButtonsOwnedLoad) {
        window.hpbSourceForced++;
      }
    });
  }, saved);
  await page.route(u => u.pathname === '/api/sessions', async route => {
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    const json = await response.json();
    json.sessions = json.sessions.filter(row => row.session_id !== continuation);
    const alternative = json.sessions.filter(row => row.profile === 'alpha' && !row.archived && !row.default_hidden && Number(row.message_count) > 0);
    if (json.active_profile === 'alpha' && json.all_profiles === false) {
      assert.deepEqual(alternative.map(row => row.session_id), [saved]);
      lookedUp.eligibleLists++;
    }
    await route.fulfill({response, json});
  });
  await page.route(u => session(u,saved,'0'), async route => {
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    const json = await response.json();
    if (mode === 'continuation') json.session.continuation_session_id = continuation;
    lookedUp.savedMetadata++;
    await route.fulfill({response, json});
  });
  await page.route(u => mode === 'messages' ? session(u,saved,'1') : session(u,continuation), route => {
    lookedUp.failed++;
    return route.fulfill({status:500, json:{error:'QA: only saved chat could not be loaded'}});
  });
  await page.route(u => session(u,source,'1'), route => { lookedUp.sourceMessages++; return route.continue(); });
  await page.route('**/api/session/new', route => { lookedUp.newChats++; return route.continue(); });
  const text = `Draft in source before ${mode} failure`;
  const draft = page.locator('#msg');
  await draft.fill(text);
  await page.locator('.hpb-button[data-profile=alpha]').click();
  await idle(page);
  await page.unrouteAll({behavior:'wait'});
  assert.ok(lookedUp.eligibleLists && lookedUp.savedMetadata && lookedUp.failed, JSON.stringify(lookedUp));
  const state = await page.evaluate(async () => ({profile:S.activeProfile, server:(await api('/api/profile/active')).name,
    sid:S.session?.session_id, forced:window.hpbSourceForced, locked:document.getElementById('composerBox').inert}));
  console.log(mode, JSON.stringify({state, lookedUp}));
  assert.deepEqual(state, {profile:'default', server:'default', sid:source, forced:1, locked:false},
    'A failed only saved chat must restore and force-reload the source before unlocking');
  assert.ok(lookedUp.sourceMessages > 0 && lookedUp.newChats === 0, 'Reload the real source transcript without creating a new chat');
  assert.equal(await draft.inputValue(), text);
  await page.locator('#msgInner').getByText(`Isolated test: ${source}`, {exact:true}).waitFor();
  assert.match(await page.locator('.hpb-status').textContent(), /Could not open profile alpha.*Active profile: default/);
}

(async () => {
  for (const mode of modes.filter(mode => !selected || mode === selected)) await run(ctx => checkFailure(ctx, mode));
})().catch(err => { console.error(err); process.exitCode = 1; });
