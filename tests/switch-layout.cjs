'use strict';
const assert = require('node:assert/strict');
const {run, idle} = require('./fixture.cjs');
const devices = {
  desktop: {viewport:{width:1440,height:900}},
  mobile: {viewport:{width:390,height:844},isMobile:true,hasTouch:true},
  tablet: {viewport:{width:820,height:1080},isMobile:true,hasTouch:true},
};
const selected = process.env.HPB_SWITCH_DEVICE;
assert.ok(!selected || Object.hasOwn(devices, selected));
const read = page => page.evaluate(() => {
  const box = document.getElementById('composerBox');
  const nav = document.getElementById('hermes-profile-buttons');
  const notice = document.getElementById('hpb-recovery');
  const pill=nav.querySelector('.hpb-pending');
  return {boxY:box.getBoundingClientRect().y, navY:nav.getBoundingClientRect().y,
    msgY:document.getElementById('msg').getBoundingClientRect().y,
    locked:box.inert, opacity:Number(getComputedStyle(box).opacity), noticeVisible:notice.getClientRects().length > 0,
    pending:pill?.dataset.profile, busy:nav.getAttribute('aria-busy'),
    pendingOpacity:pill?Number(getComputedStyle(pill).opacity):null,
    pressed:nav.querySelector('[aria-pressed=true]')?.dataset.profile,
    sendFilter:getComputedStyle(document.getElementById('btnSend')).filter,
    cursor:getComputedStyle(document.getElementById('composerWrap')).cursor,
    delay:getComputedStyle(box).transitionDelay,
    widths:[...nav.querySelectorAll('.hpb-button')].map(b=>b.getBoundingClientRect().width)};
});
const shot = (page, name) => process.env.HPB_SCREENSHOT_DIR ?
  page.screenshot({path:`${process.env.HPB_SCREENSHOT_DIR}/${name}.png`,animations:'disabled'}) : Promise.resolve();
const pin = (value,before,key) => assert.ok(Math.abs(value[key]-before[key])<=1, `${key} moved from ${before[key]} to ${value[key]}`);

async function checkSwitch({page}, label, {theme, touch, workspace}) {
  await page.evaluate(mode=>_applyTheme(mode),theme);
  if(workspace){
    await page.locator('#btnWorkspacePanelEdgeToggle').click();
    await page.waitForFunction(()=>_workspacePanelMode!=='closed');
    await page.waitForTimeout(350);
  }
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const before = await read(page);
  assert.equal(before.locked,false);
  assert.equal(before.noticeVisible,false);
  await shot(page, `switch-${label}-before`);
  let begin, release;
  const reached = new Promise(resolve => {begin=resolve;});
  const held = new Promise(resolve => {release=resolve;});
  await page.route(u => u.pathname==='/api/session' && u.searchParams.get('session_id')==='alpha_recent' &&
    u.searchParams.get('messages')==='1', async route => { begin(); await held; await route.continue(); });
  const target = page.locator('.hpb-button[data-profile=alpha]');
  if (touch) await target.tap();
  else await target.click();
  let during;
  try {
    await Promise.race([reached,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('Destination message request did not start')),9000);t.unref();})]);
    await page.waitForFunction(() => document.getElementById('composerBox').inert &&
      document.querySelector('.hpb-pending')?.dataset.profile==='alpha');
    await page.waitForFunction(() => Number(getComputedStyle(document.getElementById('composerBox')).opacity)<.9,{},{timeout:2000});
    during = await read(page);
    await shot(page, `switch-${label}-pending`);
  } finally {release();}
  await idle(page);
  await page.locator('#msgInner').getByText('Isolated test: alpha_recent',{exact:true}).waitFor();
  const after = await read(page);
  assert.equal(await page.evaluate(() => S.activeProfile), 'alpha');
  console.log(label, JSON.stringify({before,during,after}));
  assert.equal(during.busy,'true');
  assert.equal(during.pending,'alpha');
  assert.equal(during.locked,true,'While the destination loads, Send must remain blocked');
  assert.equal(after.locked,false);
  for(const key of ['boxY','navY','msgY']) {pin(during,before,key);pin(after,before,key);}
  assert.equal(during.noticeVisible,false,'Ordinary pending is not an error and must not allocate a note');
  assert.equal(during.opacity,.62);
  assert.equal(during.pendingOpacity,1);
  assert.equal(during.pressed,'default');
  assert.equal(after.pressed,'alpha');
  assert.equal(during.sendFilter,'grayscale(1)');
  assert.equal(during.cursor,'progress');
  assert.equal(during.delay,'0.35s');
  assert.equal(after.opacity,1);
  assert.deepEqual(during.widths,before.widths);
  assert.deepEqual(after.widths,before.widths);
  await shot(page, `switch-${label}-complete`);
  await page.locator('.hpb-button[data-profile=default]').click();
  await idle(page);
  await page.locator('#msgInner').getByText('Isolated test: main_recent',{exact:true}).waitFor();
}

(async()=>{
  for (const [label, device] of Object.entries(devices)) {
    if (!selected || label===selected) {
      for(const theme of label==='tablet'?['dark']:['dark','light']) {
        await run(ctx=>checkSwitch(ctx,`${label}-${theme}`,{theme,touch:device.hasTouch}),{device});
      }
      if(label==='desktop') await run(ctx=>checkSwitch(ctx,'desktop-workspace',{theme:'dark',workspace:true}),{device});
    }
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
