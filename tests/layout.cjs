'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {launchBrowser, contextOptions} = require('./browser.cjs');
const {url} = JSON.parse(fs.readFileSync(process.argv[2]));
assert.equal(new URL(url).hostname, '127.0.0.1');
const bar = '#hermes-profile-buttons';
const settings = '#hpb-config-dialog';
const shot = (page, name) => process.env.HPB_SCREENSHOT_DIR ?
  page.screenshot({path: `${process.env.HPB_SCREENSHOT_DIR}/${name}.png`, animations: 'disabled'}) : Promise.resolve();
const ordered = (page, selector) => page.locator(selector).evaluateAll(items => items.map(el => el.dataset.profile));
const waitNames = (page, names) => page.waitForFunction(names => JSON.stringify([...document.querySelectorAll('.hpb-list button')].map(e => e.dataset.profile)) === JSON.stringify(names), names);

async function open(browser, options) {
  const page = await browser.newPage(contextOptions({locale: 'en-US', reducedMotion: 'reduce', ...options}));
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const pending = {approval: null, clarify: null};
  for (const kind of Object.keys(pending)) {
    await page.route(new RegExp(`/api/${kind}/pending(?:\\?|$)`), route => {
      const request = new URL(route.request().url());
      const prompt = request.searchParams.get('session_id') === 'main_recent' ? pending[kind] : null;
      return route.fulfill({json: {pending: prompt, pending_count: prompt ? 1 : 0}});
    });
  }
  await page.goto(new URL('session/main_recent', url).href);
  if (!(await page.evaluate(() => api('/api/onboarding/status'))).completed) {
    await page.locator('#onboardingOverlay').getByRole('button', {name: 'Skip setup', exact: true}).click();
  }
  await page.locator('#onboardingOverlay').waitFor({state: 'hidden'});
  await page.locator(`${bar} [aria-pressed="true"]`).waitFor();
  await page.waitForFunction(() => S._bootReady && S.session?.session_id === 'main_recent');
  return {page, errors, pending};
}

async function flyouts(page, label, pending) {
  const nav = page.locator(bar);
  // Reload can restore the toolbar before hydration/initial approval polling
  // settles. Don't race the fixture prompt against that earlier empty tick.
  await page.waitForFunction(() => S._bootReady && S.session?.session_id === 'main_recent' && !_loadingSessionId &&
    (typeof _approvalFallbackPollInFlight === 'undefined' || !_approvalFallbackPollInFlight));
  const normal = await page.locator('#composerBox').boundingBox();
  const assertFlyout = async (control, name) => {
    const item = page.locator(control);
    await item.waitFor();
    await nav.waitFor({state: 'hidden'}).catch(async error => {
      const state=await page.evaluate(selector=>({sid:S.session?.session_id,
        card:document.querySelector(selector)?.closest('.approval-card,.clarify-card,.composer-terminal-panel')?.className,
        flyouts:[...document.querySelectorAll('#composerWrap .composer-flyout > *')].map(e=>e.className)}), control);
      throw new Error(`${label}/${name}: profile row still visible ${JSON.stringify(state)}`, {cause:error});
    });
    // Hit testing detects panels that are present in the DOM but covered by another surface.
    await page.waitForFunction(selector => {
      const el = document.querySelector(selector);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }, control).catch(async error => {
      await shot(page, `debug-${label}-${name}`);
      const state = await item.evaluate(el => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {rect: r.toJSON(), viewport: [innerWidth, innerHeight], hit: hit?.outerHTML.slice(0, 230), sidebar: document.querySelector('.sidebar')?.className};
      });
      throw new Error(`${label}/${name}: ${JSON.stringify(state)}`, {cause:error});
    });
    const box = await page.locator('#composerBox').boundingBox();
    assert.ok(Math.abs(box.y - normal.y) < 3, `${name}: composer lost its anchor`);
    await shot(page, `${label}-${name}`);
  };
  // Keep the synthetic server state consistent with the displayed card: the
  // native WebUI poller can run while layout and hit testing are in progress.
  pending.approval = {approval_id: 'qa', command: 'echo fixture', description: 'Layout test only', _session_id: 'main_recent'};
  await page.evaluate(async () => {
    const data = await api('/api/approval/pending?session_id=main_recent');
    showApprovalCard(data.pending, data.pending_count);
  });
  await assertFlyout('#approvalBtnOnce', 'approval');
  pending.approval = null;
  await page.evaluate(() => hideApprovalCard(true));
  await nav.waitFor();
  pending.clarify = {clarify_id: 'qa', question: 'Choose a test option', choices_offered: ['First choice', 'Second choice'], _session_id: 'main_recent'};
  await page.evaluate(async () => {
    const data = await api('/api/clarify/pending?session_id=main_recent');
    showClarifyCard(data.pending);
  });
  await assertFlyout('#clarifySubmit', 'clarify');
  pending.clarify = null;
  await page.evaluate(() => hideClarifyCard(true));
  await nav.waitFor();
  // Render the actual WebUI terminal without starting a shell or running commands.
  await page.route('**/api/terminal/**', r => r.fulfill({json: {ok: true}}));
  await page.evaluate(() => toggleComposerTerminal(true));
  await assertFlyout('#btnTerminalCollapse', 'terminal');
  await page.locator('#btnTerminalCollapse').click();
  await assertFlyout('#btnTerminalExpand', 'terminal-dock');
  await page.locator('#btnTerminalDockClose').click();
  await nav.waitFor();

  await shot(page, `${label}-handoff-row-before`);
  await page.evaluate(() => _showHandoffHint(S.session.session_id, 3));
  const handoff = page.locator('#handoffHintBar');
  await handoff.waitFor();
  await nav.waitFor({state: 'hidden', timeout: 2500}).catch(error => {
    throw new Error(`${label}: visible handoff must give its space priority over the profile row`, {cause: error});
  });
  const dismiss = handoff.getByRole('button', {name: 'Close'});
  await dismiss.click({trial: true});
  await shot(page, `${label}-handoff`);
  await dismiss.click();
  await handoff.waitFor({state: 'hidden'});
  await nav.waitFor();

  await page.evaluate(() => {
    const sid = S.session.session_id;
    const queue = _getSessionQueue(sid, true);
    queue.push({text:'First queued test message', files:[], _queued_at:101},
      {text:'Second queued test message', files:[], _queued_at:102});
    updateQueueBadge(sid);
  });
  const queueControl = '#queueCard [aria-label="Hide queue panel"]';
  await page.locator(queueControl).click();
  const pill = page.locator('#queuePill');
  await pill.waitFor();
  await nav.waitFor();
  assert.match(await pill.textContent(), /2 queued/i);
  await pill.evaluate(el => el.parentElement.getAnimations().forEach(animation => animation.finish()));
  const [row, pillBox, box] = await Promise.all([nav.boundingBox(), pill.boundingBox(), page.locator('#composerBox').boundingBox()]);
  assert.ok(row.y + row.height <= pillBox.y + 1);
  const nativeGap = await page.evaluate(() => {
    const row = document.getElementById('hermes-profile-buttons');
    row.hidden = true;
    const gap = document.getElementById('composerBox').getBoundingClientRect().top - document.getElementById('queuePill').getBoundingClientRect().bottom;
    row.hidden = false;
    return gap;
  });
  assert.ok(Math.abs(box.y - pillBox.y - pillBox.height - nativeGap) < 1, 'Extension changed the native gap between queue pill and composer');
  await shot(page, `${label}-queue`);
  await pill.click();
  assert.equal(await page.locator('#queueCard .queue-card-row').count(), 2);
  await assertFlyout(queueControl, 'queue-expanded');
  await page.locator('#queueCard [aria-label="Clear all queued messages"]').click();
  await nav.waitFor();
}

(async () => {
  const browser = await launchBrowser({headless:true});
  try {
    for (const [label, width, height, touch] of [['desktop', 1440, 900, false], ['mobile', 390, 844, true], ['tablet-820', 820, 1180, true], ['landscape', 844, 390, true]]) {
      const {page, errors, pending} = await open(browser, {viewport: {width, height}, isMobile: touch, hasTouch: touch});
      const buttons = '.hpb-list .hpb-button';
      const long = 'long-profile-name-for-layout';
      const initial = await ordered(page, buttons);
      assert.ok(initial.length >= 10 && initial.includes(long), `profile fixture: ${initial}`);
      const nav = page.locator(bar);
      const gear = nav.locator('.hpb-configure');
      const dialog = page.locator(settings);
      const defaults = page.locator(`${buttons}[data-profile="default"]`);
      const initialLong = page.locator(`${buttons}[data-profile="${long}"]`);
      assert.equal(await defaults.getAttribute('aria-pressed'), 'true');
      assert.equal(await nav.locator('button').evaluateAll(nodes => nodes.filter(button => button.tabIndex === 0 && !button.disabled).length), 1,
        'The toolbar must contribute exactly one keyboard tab stop');
      assert.equal(await gear.locator('svg[aria-hidden=true]').count(), 1);
      if (label === 'desktop') {
        await defaults.focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await page.evaluate(() => document.activeElement?.dataset.profile), initial[1]);
        assert.equal(await defaults.getAttribute('aria-pressed'), 'true');
        await page.keyboard.press('End');
        assert.equal(await gear.evaluate(el => document.activeElement === el), true);
        await page.keyboard.press('Home');
        assert.equal(await defaults.evaluate(el => document.activeElement === el), true);
      }
      assert.equal(await initialLong.getAttribute('title'), `Switch to profile ${long}${touch ? '' : '. Drag to reorder'}`);
      const metrics = await page.evaluate(() => {
        const box = id => document.getElementById(id).getBoundingClientRect();
        const nav = box('hermes-profile-buttons');
        const composer = box('composerBox');
        const list = document.querySelector('.hpb-list');
        const pressed = list.querySelector('[aria-pressed=true]').getBoundingClientRect();
        const g = document.querySelector('.hpb-configure').getBoundingClientRect();
        const name = list.querySelector('[data-profile="long-profile-name-for-layout"] .hpb-button-name');
        const widthWithRow = document.documentElement.scrollWidth;
        const row = document.getElementById('hermes-profile-buttons');
        row.hidden = true;
        const widthWithoutRow = document.documentElement.scrollWidth;
        row.hidden = false;
        return {widthDiff: Math.abs(nav.width-composer.width), leftDiff: Math.abs(nav.x-composer.x), coarse: matchMedia('(pointer:coarse)').matches, pressedHeight: pressed.height, pressedWidth: pressed.width, gearHeight:g.height, gearWidth:g.width, clipped: name.scrollWidth > name.clientWidth, widthWithRow, widthWithoutRow};
      });
      assert.ok(metrics.widthDiff < 1 && metrics.leftDiff < 1 && metrics.clipped && metrics.widthWithRow <= metrics.widthWithoutRow, JSON.stringify(metrics));
      if (touch) assert.ok(metrics.coarse && [metrics.pressedHeight, metrics.pressedWidth, metrics.gearHeight, metrics.gearWidth].every(px => px >= 44), JSON.stringify(metrics));
      if (label === 'mobile') {
        const viewport = nav.locator('.hpb-list');
        const rowHeight = (await nav.boundingBox()).height;
        await viewport.evaluate(el => {el.scrollLeft = 0;});
        await page.waitForFunction(() => document.querySelector('.hpb-list').matches('.hpb-more-end:not(.hpb-more-start)'));
        await viewport.evaluate(el => {el.scrollLeft = el.scrollWidth;});
        await page.waitForFunction(() => document.querySelector('.hpb-list').matches('.hpb-more-start:not(.hpb-more-end)'));
        assert.equal((await nav.boundingBox()).height, rowHeight);
        await viewport.evaluate(el => {el.scrollLeft = 0;});
        await page.evaluate(() => _applyTheme('light'));
        await shot(page, 'mobile-light-theme');
        await page.evaluate(() => _applyTheme('dark'));
      }
      // Put the long name and the active profile in the same viewport for evidence.
      const longFirst = [initial[0], long, ...initial.slice(1).filter(name => name !== long)];
      await page.evaluate(order => {
        hermesExt.storage.forExtension('profile-buttons').set('profileOrder', order);
        dispatchEvent(new Event('storage'));
      }, longFirst);
      await waitNames(page, longFirst);
      await shot(page, `${label}-profiles`);

      await gear.click();
      await dialog.locator('input').first().waitFor();
      assert.deepEqual(await ordered(page, `${settings} input`), longFirst);
      assert.equal(await dialog.locator('.hpb-choices button').count(), initial.length * 2, 'Each profile retains both reorder buttons');
      const move = dialog.getByRole('button', {name: `Move up: ${long}`, exact: true});
      if (touch) {
        const size = await move.boundingBox();
        assert.ok(size.width >= 44 && size.height >= 44);
        await move.tap();
      } else {
        await move.focus();
        await page.keyboard.press('Enter');
      }
      const reordered = [long, longFirst[0], ...longFirst.slice(2)];
      assert.deepEqual(await ordered(page, `${settings} input`), reordered);
      assert.ok(await dialog.getByRole('button', {name:`Move down: ${long}`,exact:true}).evaluate(el=>el===document.activeElement));
      assert.deepEqual(await ordered(page, buttons), longFirst, 'Unsaved move leaked to the row');
      if (label === 'desktop') await shot(page, 'settings');
      await dialog.locator('[data-action="none"]').click();
      await dialog.locator('[data-action="save"]').click();
      assert.equal(await dialog.getByRole('alert').textContent(), 'Select at least one profile.');
      await dialog.locator('[data-action="all"]').click();
      await dialog.locator('[data-action="save"]').click();
      await dialog.waitFor({state:'detached'});
      await waitNames(page, reordered);
      assert.ok(await gear.evaluate(el=>el === document.activeElement));
      await page.reload();
      await waitNames(page, reordered);
      await gear.click();
      await dialog.locator('input').first().waitFor();
      await dialog.getByRole('button', {name:`Move down: ${long}`,exact:true}).click();
      assert.deepEqual(await ordered(page, `${settings} input`), longFirst);
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'detached'});
      assert.deepEqual(await ordered(page, buttons), reordered, 'Cancel saved the preview');
      if (label === 'desktop') {
        const [a,b] = await Promise.all([page.locator(buttons).nth(0).boundingBox(),page.locator(buttons).nth(1).boundingBox()]);
        await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
        await page.mouse.down();
        await page.mouse.move(b.x+b.width-3,b.y+b.height/2,{steps:10});
        await page.mouse.up();
        await waitNames(page, longFirst);
        assert.equal(await defaults.getAttribute('aria-pressed'), 'true', 'Mouse reorder switched profile');
      }
      if (label === 'desktop' || label === 'mobile') await flyouts(page,label,pending);
      if (label === 'mobile') {
        await page.locator('#msg').tap();
        await page.locator('#msg').fill('Test: viewport with the on-screen keyboard space reserved.');
        // Establish the starting focus after the native flyout/queue close
        // and its animation frames, before changing the emulated viewport.
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await page.waitForFunction(() => !_loadingSessionId && !document.getElementById('composerBox').inert);
        await page.locator('#msg').focus();
        await page.waitForFunction(() => document.activeElement?.id === 'msg' && !_loadingSessionId);
        // Headless Chromium cannot open an OS IME. Exercise its equivalent reduced viewport.
        await page.setViewportSize({width, height: height - 315});
        await page.waitForFunction(() => {
          const box = document.getElementById('composerBox').getBoundingClientRect();
          return document.activeElement?.id === 'msg' && box.bottom <= innerHeight+1 && box.top > 0;
        });
        await nav.waitFor();
        await shot(page, 'mobile-keyboard-viewport-simulation');
      }
      assert.deepEqual(errors, []);
      await page.context().close();
      console.log(`PASS ${label}: ${initial.length} profiles, sizing, reorder, persistence, cancel, empty selection${label === 'desktop' || label === 'mobile' ? ', approval/clarify/terminal/queue' : ''}`);
    }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
