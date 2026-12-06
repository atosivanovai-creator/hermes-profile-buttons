'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {launchBrowser} = require('./browser.cjs');
const {url} = JSON.parse(fs.readFileSync(process.argv[2]));
assert.equal(new URL(url).hostname, '127.0.0.1');

(async () => {
  const browser = await launchBrowser({headless:true});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}, locale: 'en-US'});
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const idle = () => page.waitForFunction(() => document.getElementById('hermes-profile-buttons')?.getAttribute('aria-busy') === 'false' && !_loadingSessionId);
    const profile = name => page.locator(`.hpb-button[data-profile="${name}"]`);
    const draft = page.locator('#msg');
    const check = async (name, sid) => {
      await idle();
      assert.deepEqual(await page.evaluate(async () => ({name: S.activeProfile, sid: S.session?.session_id, server: (await api('/api/profile/active')).name})), {name, sid, server: name});
      assert.equal(await profile(name).getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#composerBox').evaluate(el => el.inert), false);
      await page.locator('#msgInner').getByText(`Isolated test: ${sid}`, {exact: true}).waitFor();
    };
    const missing = (sid, status = 404) => page.route(u => u.pathname === '/api/session' && u.searchParams.get('session_id') === sid, r => r.fulfill({status, json: {error: 'QA: destination unavailable'}}));

    const clearRoutes = () => page.unrouteAll({behavior: 'wait'});
    const toast = page.locator('.toast.error, .toast.toast-error, #toast.error, #toast.toast-error');
    await page.goto(new URL('session/main_recent', url).href);
    if (!(await page.evaluate(() => api('/api/onboarding/status'))).completed) {
      await page.locator('#onboardingOverlay').getByRole('button', {name: 'Skip setup', exact: true}).click();
    }
    await page.locator('#onboardingOverlay').waitFor({state: 'hidden'});
    await check('default', 'main_recent');

    const parent = 'alpha_recent', child = 'alpha_older';
    let parentsRead = 0, childrenRead = 0;
    const hintContinuation = () => page.route(u => u.pathname === '/api/session' && u.searchParams.get('session_id') === parent && u.searchParams.get('messages') === '0', async route => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      const json = await response.json();
      json.session.continuation_session_id = child;
      parentsRead++;
      await route.fulfill({response, json});
    });
    await hintContinuation();
    await page.route(u => u.pathname === '/api/session' && u.searchParams.get('session_id') === child, async route => {
      childrenRead++;
      await route.fulfill({status: 500, json: {error: 'QA: continuation load failed'}});
    });
    const beforeContinuation = 'QA draft before a failed continuation.';
    await draft.fill(beforeContinuation);
    await profile('alpha').click();
    await idle();
    assert.ok(parentsRead > 0 && childrenRead > 0, 'WebUI must request the parent and its continuation');
    assert.equal(await page.evaluate(() => S.activeProfile), 'default', 'a failed owned continuation must roll back, not masquerade as newer navigation');
    await check('default', 'main_recent');
    assert.equal(await draft.inputValue(), beforeContinuation);
    await toast.filter({hasText: /alpha.*default/i}).waitFor();
    await clearRoutes();
    console.log('PASS failed continuation restores source profile, exact chat, and draft');

    await draft.fill('QA draft belongs to the default profile only.');
    await missing('alpha_recent');
    await profile('alpha').click();
    await check('default', 'main_recent');
    assert.equal(await draft.inputValue(), 'QA draft belongs to the default profile only.');
    const failure = page.locator('#hermes-profile-buttons .hpb-status');
    assert.match(await failure.textContent(), /alpha.*default/i);
    await toast.filter({hasText: /alpha.*default/i}).waitFor();
    if (process.env.HPB_SCREENSHOT_DIR) await page.screenshot({path: `${process.env.HPB_SCREENSHOT_DIR}/failed-switch.png`});
    await clearRoutes();
    await profile('alpha').click();
    await check('alpha', 'alpha_recent');
    assert.equal(await draft.inputValue(), '');
    console.log('PASS destination 404 restores source, transcript, draft, pressed state and error toast; retry succeeds');

    await profile('default').click();
    await check('default', 'main_recent');
    await missing('alpha_recent');
    await profile('alpha').click();
    await check('alpha', 'alpha_older');
    assert.equal(await page.evaluate(() => hermesExt.storage.forExtension('profile-buttons').get('lastSession:alpha')), 'alpha_older');
    await clearRoutes();
    console.log('PASS stale remembered chat falls back to another usable chat and repairs last-session state');

    await profile('default').click();
    await check('default', 'main_recent');
    await page.evaluate(() => hermesExt.storage.forExtension('profile-buttons').set('lastSession:beta', 'deleted_beta'));
    await page.route('**/api/session/new', r => r.fulfill({status: 503, json: {error: 'QA: new chat unavailable'}}));
    await profile('beta').click();
    await check('default', 'main_recent');
    assert.equal(await page.evaluate(() => hermesExt.storage.forExtension('profile-buttons').get('lastSession:beta', null)), null);
    await clearRoutes();
    await profile('beta').click();
    await idle();
    assert.deepEqual(await page.evaluate(() => [S.activeProfile, S.session?.profile, S.messages.length]), ['beta', 'beta', 0]);
    console.log('PASS new-chat failure rolls back; stale remembered ID is cleared and retry creates a new chat');

    await profile('default').click();
    await check('default', 'main_recent');
    let reached, release;
    const paused = new Promise(resolve => { reached = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(u => u.pathname === '/api/session' && u.searchParams.get('session_id') === 'alpha_older', async r => {
      reached();
      await gate;
      await r.fulfill({status: 404, json: {error: 'QA: late destination failure'}});
    });
    await profile('alpha').click();
    await Promise.race([paused, new Promise((_, reject) => {const t = setTimeout(() => reject(Error('Target request never reached')), 9000); t.unref();})]);
    try { await page.evaluate(() => loadSession('alpha_recent', {skipProfileResolve: true})); }
    finally { release(); }
    await check('alpha', 'alpha_recent');
    assert.doesNotMatch(await failure.textContent(), /default/);
    await clearRoutes();
    console.log('PASS a late destination 404 cannot roll back newer WebUI navigation');

    await profile('default').click();
    await check('default', 'main_recent');
    let failedDraftWrites = 0;
    await page.route('**/api/session/draft', r => {
      if (r.request().method() !== 'POST') return r.continue();
      failedDraftWrites++;
      return r.fulfill({status: 409, json: {error: 'QA: draft write rejected'}});
    });
    await draft.fill('QA: reject the draft write and keep navigation available.');
    await profile('alpha').click();
    await check('alpha', 'alpha_recent');
    assert.ok(failedDraftWrites > 0);
    await clearRoutes();
    await profile('default').click();
    await check('default', 'main_recent');
    console.log('PASS a rejected source draft save does not abort navigation');

    await missing('alpha_recent');
    await missing('alpha_older');
    let refusedRollback = 0;
    await page.route('**/api/profile/switch', route => {
      if (route.request().postDataJSON().name !== 'default') return route.continue();
      refusedRollback++;
      return route.fulfill({status: 503, json: {error: 'QA: rollback switch refused'}});
    });
    await profile('alpha').click();
    await idle();
    assert.ok(refusedRollback > 0);
    assert.equal((await page.evaluate(() => api('/api/profile/active'))).name, 'alpha');
    const recovery = page.locator('#hpb-recovery');
    await recovery.waitFor({timeout: 2000});
    assert.match(await recovery.textContent(), /profile alpha.*(?:choose|pick).*conversation.*start a new chat/i);
    assert.equal(await page.locator('#composerBox').evaluate(el => el.inert), true);
    assert.ok(await page.locator('#composerBox').evaluate(el => Number(getComputedStyle(el).opacity) < 1), 'A locked composer must also look disabled');
    assert.ok(await recovery.evaluate(el => !el.closest('[inert]')));
    if (process.env.HPB_SCREENSHOT_DIR) await page.screenshot({path: `${process.env.HPB_SCREENSHOT_DIR}/failed-rollback.png`});
    await clearRoutes();
    await page.evaluate(() => loadSession('alpha_recent', {skipProfileResolve: true}));
    await check('alpha', 'alpha_recent');
    await recovery.waitFor({state: 'hidden'});
    assert.equal(await page.locator('#composerBox').evaluate(el => Number(getComputedStyle(el).opacity)), 1);
    console.log('PASS refused rollback leaves an actionable visible explanation and native navigation unlocks the composer');

    await profile('default').click();
    await check('default', 'main_recent');
    await missing('alpha_recent');
    await missing('alpha_older');
    await missing('main_recent', 500);
    await profile('alpha').click();
    await idle();
    assert.equal((await page.evaluate(() => api('/api/profile/active'))).name, 'default');
    await recovery.waitFor();
    assert.match(await recovery.textContent(), /profile alpha.*previous chat.*start a new chat.*active profile: default\. The message box is paused/i);
    await clearRoutes();
    await page.locator('#btnNewChat:visible, #btnTitlebarNewChat:visible').first().click();
    await page.waitForFunction(() => S.session?.session_id !== 'main_recent' && S.session?.profile === 'default');
    await recovery.waitFor({state:'hidden',timeout:3000});
    assert.equal(await page.locator('#composerBox').evaluate(el => el.inert), false);
    await page.waitForFunction(()=>document.activeElement?.id==='msg');
    console.log('PASS a failed source reload is explained; the native New Chat control clears the lock and restores focus');

    const saveAlphaParent = () => page.evaluate(sid => hermesExt.storage.forExtension('profile-buttons').set('lastSession:alpha', sid), parent);
    await saveAlphaParent();
    await hintContinuation();
    await profile('alpha').click();
    await check('alpha', child);
    assert.equal(await page.evaluate(() => hermesExt.storage.forExtension('profile-buttons').get('lastSession:alpha')), child);
    await clearRoutes();
    console.log('PASS a successful continuation is fully loaded and remembered, not its parent');

    await profile('default').click();
    await idle();
    await saveAlphaParent();
    await hintContinuation();
    let childReached, releaseChild;
    const childStarted = new Promise(resolve => { childReached = resolve; });
    const childPaused = new Promise(resolve => { releaseChild = resolve; });
    await page.route(u => u.pathname === '/api/session' && u.searchParams.get('session_id') === child, async route => {
      childReached();
      await childPaused;
      await route.fulfill({status: 500, json: {error: 'QA: late continuation failure'}});
    });
    await profile('alpha').click();
    try {
      await Promise.race([childStarted, new Promise((_, reject) => {
        const timer = setTimeout(() => reject(Error('Continuation never reached')), 9000); timer.unref();
      })]);
      await page.evaluate(sid => loadSession(sid, {force:true, skipContinuationResolve:true, skipProfileResolve:true}), parent);
    } finally { releaseChild(); }
    await check('alpha', parent);
    await recovery.waitFor({state:'hidden'});
    await clearRoutes();
    console.log('PASS a late continuation failure cannot override a newer native visit to its parent');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
