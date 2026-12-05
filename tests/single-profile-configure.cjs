'use strict';
const assert = require('node:assert/strict');
const {run, idle} = require('./fixture.cjs');

run(async ({page, root}) => {
  const expected = {selectedProfiles:['alpha','default'],profileOrder:['alpha','default','beta'],'lastSession:alpha':'alpha_recent'};
  const get = () => page.evaluate(() => {
    const storage = hermesExt.storage.forExtension('profile-buttons');
    return Object.fromEntries(['selectedProfiles','profileOrder','lastSession:alpha'].map(k => [k,storage.get(k,null)]));
  });
  await page.evaluate(state => {
    const storage = hermesExt.storage.forExtension('profile-buttons');
    for (const [k,v] of Object.entries(state)) {
      if (!storage.set(k,v)) throw Error('Fixture settings did not save');
    }
  }, expected);
  const profiles = u => u.pathname === '/api/profiles';
  let isolatedReads = 0;
  const scoped = async r => {
    const response = await r.fetch();
    const json = await response.json();
    assert.equal(response.status(),200);
    json.single_profile_mode = true;
    json.profiles = json.profiles.filter(p => p.name === 'default');
    assert.equal(json.profiles.length,1);
    isolatedReads++;
    await r.fulfill({response,json});
  };
  await page.route(profiles, scoped);
  const sessionURL = new URL('session/main_recent',root).href;
  await page.goto(sessionURL);
  await idle(page);
  const bar = page.locator('#hermes-profile-buttons');
  assert.notEqual(await bar.getAttribute('hidden'),null);
  assert.deepEqual(await get(),expected);
  await page.locator('.rail button[data-panel=settings]').click();
  await page.locator('button[data-settings-section=extensions]:visible').click();
  await page.locator('[data-extensions-tab=installed]').click();
  await page.waitForFunction(() => !!document.querySelector('.extension-installed-row[data-extension-id=profile-buttons]'));
  // The host's concurrent status/gallery renders can leave an older row
  // painted even though Configure has registered. Confirm the real runtime
  // registration, then invoke the native refresh before testing its control.
  // Do not fabricate the button or call the extension's editor directly.
  await page.waitForFunction(() => window.HermesExtensionSettings?._configureStateForExtension('profile-buttons').available === true);
  await page.evaluate(() => loadExtensionsGallery());
  const configure = page.locator('button[data-extension-configure-id=profile-buttons]:visible');
  await configure.waitFor();
  await configure.click();
  await page.waitForFunction(() => !!document.querySelector('#hpb-config-dialog input[data-profile]') ||
    document.querySelector('#toast')?.textContent.includes('single-profile mode'));
  const scopedDialog = page.locator('#hpb-config-dialog[open]');
  const choice = scopedDialog.locator('input[data-profile]');
  const scopedSave = scopedDialog.locator('[data-action=save]');
  const writable = !!(await choice.count() && await scopedSave.isEnabled());
  if (writable) {
    assert.deepEqual(await choice.evaluateAll(boxes => boxes.map(box => [box.dataset.profile,box.checked])),[['default',true]]);
    await scopedSave.click(); // No profile edits; unchanged checked fixture selection.
  }
  await scopedDialog.waitFor({state:'detached'});
  const scopedState = await get();
  await page.unroute(profiles, scoped);
  await page.goto(sessionURL);
  await idle(page);
  await bar.waitFor();
  const after = {storage:await get(),buttons:await bar.locator('.hpb-button').evaluateAll(nodes => nodes.map(n => n.dataset.profile))};
  console.log('single-profile expected:',JSON.stringify({storage:expected,buttons:['alpha','default']}));
  console.log('single-profile observed:',JSON.stringify({isolatedReads,scopedToolbarHidden:true,writable,scopedState,...after}));
  assert.ok(isolatedReads > 0);
  assert.deepEqual(after, {storage:expected,buttons:['alpha','default']});
  assert.equal(writable, false, 'Native Configure must not make an isolated list writable');

  const gear = bar.locator('.hpb-configure');
  const dialog = page.locator('#hpb-config-dialog[open]');
  const save = dialog.locator('[data-action=save]');
  const prefsUnavailable = r => r.fulfill({status:503,json:{error:'QA: profile refresh unavailable'}});
  await page.route(profiles, prefsUnavailable);
  await gear.click();
  await dialog.getByText('Could not load profiles. Close this dialog and try again.',{exact:true}).waitFor();
  assert.equal(await save.isEnabled(), false);
  assert.deepEqual(await get(), expected);
  await dialog.locator('[data-action=cancel]').click();
  await page.unroute(profiles, prefsUnavailable);

  await gear.click();
  await dialog.locator('input[data-profile=alpha]').uncheck();
  await page.route(profiles, prefsUnavailable);
  await save.click();
  const alert = dialog.getByRole('alert');
  await alert.waitFor();
  assert.equal(await alert.textContent(), 'Could not load profiles. Close this dialog and try again.');
  assert.deepEqual(await get(), expected);
  assert.equal(await save.isEnabled(), false);
  await dialog.locator('[data-action=cancel]').click();
  await page.unroute(profiles, prefsUnavailable);

  await gear.click();
  await dialog.locator('input[data-profile=alpha]').uncheck();
  const scopedReadsBeforeSave = isolatedReads;
  await page.route(profiles, scoped);
  await save.click();
  await dialog.getByRole('alert').waitFor();
  assert.ok(isolatedReads > scopedReadsBeforeSave, 'Save must confirm the current mode instead of trusting the opening response');
  assert.deepEqual(await get(), expected);
  assert.equal(await save.isEnabled(), false);
  console.log('PASS unavailable refresh and mode change before Save cannot overwrite preferences');
}).catch(err => {console.error(err); process.exitCode = 1;});
