'use strict';
const assert = require('node:assert/strict');
const {run, idle} = require('./fixture.cjs');

run(async ({page, context, root}) => {
  const tab = await context.newPage();
  await tab.goto(new URL('session/main_recent', root).href);
  await idle(tab);
  await page.bringToFront();
  const pill = name => page.locator(`.hpb-button[data-profile=${name}]`);
  const state = () => page.evaluate(() => {
    const toolbar = document.querySelector('#hermes-profile-buttons');
    const key = b => b.dataset.profile || 'gear';
    const active = document.activeElement;
    return {focus:toolbar.contains(active) ? key(active) : active.id || active.tagName, inToolbar:toolbar.contains(active),
      stops:[...toolbar.querySelectorAll('button')].filter(b => !b.disabled && b.tabIndex === 0).map(key),
      order:[...toolbar.querySelectorAll('.hpb-button')].map(key)};
  });
  const compose = async phase => {
    const msg = page.locator('#msg');
    await msg.fill('fixture text');
    await msg.evaluate(el => el.setSelectionRange(3,3));
    await page.keyboard.press('ArrowLeft');
    const observed = await msg.evaluate(el => ({focused:document.activeElement===el,caret:el.selectionStart}));
    assert.deepEqual(observed, {focused:true,caret:2});
    console.log(`PASS native Compose (${phase}): ${JSON.stringify(observed)}`);
  };
  await compose('before');
  await pill('default').focus();
  const original = await state();
  await page.keyboard.press('ArrowRight');
  const before = await state();
  assert.equal(before.focus, original.order[1]);
  assert.deepEqual(before.stops, [before.focus]);
  await page.keyboard.press('Tab');
  assert.equal((await state()).inToolbar, false);
  await page.keyboard.press('Shift+Tab');
  assert.equal((await state()).focus, before.focus);
  console.log(`PASS real Tab exits and Shift+Tab returns to the one toolbar stop: ${before.focus}`);
  const order = [before.order[2],before.order[0],before.order[1],...before.order.slice(3)];
  await page.evaluate(() => {
    window.reviewOrderEvent = null;
    window.addEventListener('storage', e => {
      if (e.isTrusted && e.newValue?.includes('profileOrder')) window.reviewOrderEvent = {trusted:e.isTrusted,key:e.key};
    });
  });
  await tab.evaluate(order => {
    if (!hermesExt.storage.forExtension('profile-buttons').set('profileOrder',order)) throw Error('Fixture order did not save');
  }, order);
  await page.waitForFunction(order => window.reviewOrderEvent?.trusted && JSON.stringify([...document.querySelectorAll('.hpb-button')].map(b => b.dataset.profile)) === JSON.stringify(order), order);
  const after = await state();
  await page.keyboard.press('ArrowRight');
  const arrow = await state();
  const next = order[order.indexOf(before.focus)+1] ?? 'gear';
  console.log('reorder expected:',JSON.stringify({focus:before.focus,stops:[before.focus],nextArrowFocus:next}));
  console.log('reorder observed:',JSON.stringify({focus:after.focus,stops:after.stops,nextArrowFocus:arrow.focus,event:await page.evaluate(() => window.reviewOrderEvent)}));
  await pill(before.focus).focus();
  await page.keyboard.press('ArrowRight');
  assert.equal((await state()).focus, next);
  console.log(`PASS explicit refocus positive control: ArrowRight -> ${next}`);
  await compose('after');
  const anotherOrder = [...order].reverse();
  await tab.evaluate(order => {
    if (!hermesExt.storage.forExtension('profile-buttons').set('profileOrder',order)) throw Error('Fixture order did not save');
  }, anotherOrder);
  await page.waitForFunction(order => JSON.stringify([...document.querySelectorAll('.hpb-button')].map(b => b.dataset.profile)) === JSON.stringify(order), anotherOrder);
  assert.equal((await state()).focus, 'msg', 'A storage update must not pull focus away from the composer');
  assert.equal(await page.locator('#msg').evaluate(el => el.selectionStart), 2);
  assert.deepEqual({focus:after.focus,stops:after.stops,nextArrowFocus:arrow.focus}, {focus:before.focus,stops:[before.focus],nextArrowFocus:next});
}).catch(err => {console.error(err); process.exitCode = 1;});
