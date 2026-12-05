'use strict';
const assert = require('node:assert/strict');
const {run, idle} = require('./fixture.cjs');

run(async ({page}) => {
  const draft = 'QA source draft: do not send in alpha';
  await page.locator('#msg').fill(draft);
  let chatStarts = 0;
  await page.route('**/api/chat/start', r => {
    chatStarts++;
    return r.fulfill({status:503,json:{error:'QA: no dispatch allowed'}});
  });
  const isSession = sid => u => u.pathname === '/api/session' && u.searchParams.get('session_id') === sid;
  const source = isSession('main_recent');
  const dest = isSession('alpha_recent');
  let sourceReads = 0, destReads = 0, release;
  const gate = new Promise(r => {release = r;});
  const failDest = async r => {
    destReads++;
    await gate;
    await r.fulfill({status:500,json:{error:'QA: refused destination load'}});
  };
  const failSource = r => {
    sourceReads++;
    return r.fulfill({status:500,json:{error:'QA: refused source reload'}});
  };
  await page.route(dest, failDest);
  await page.route(source, failSource);
  await page.locator('.hpb-button[data-profile=alpha]').click();
  try {
    await page.waitForFunction(() => S.activeProfile === 'alpha' && S.session?.session_id === 'main_recent' && document.querySelector('#composerBox').inert);
    const send = await page.locator('#btnSend').boundingBox();
    assert.ok(send, 'Send button must be rendered');
    await page.mouse.click(send.x + send.width / 2, send.y + send.height / 2);
  } finally { release(); }
  await idle(page);
  const recovery = page.locator('#hpb-recovery');
  await recovery.waitFor();
  assert.ok(destReads > 0 && sourceReads > 0, JSON.stringify({destReads, sourceReads}));
  assert.equal(chatStarts, 0);
  console.log(`PASS a trusted mouse click on Send during wrong-profile transition made ${chatStarts} chat/start requests (blocked at edge as well)`);
  await page.unroute(dest, failDest);
  await page.unroute(source, failSource);
  let healthyReads = 0;
  let releaseHealthy, reachedHealthy;
  const heldHealthy = new Promise(resolve => { releaseHealthy = resolve; });
  const startedHealthy = new Promise(resolve => { reachedHealthy = resolve; });
  await page.route(source, async r => {
    healthyReads++;
    reachedHealthy();
    await heldHealthy;
    await r.continue();
  });
  const row = page.locator('.session-open-control[data-sid=main_recent]:visible');
  await row.waitFor();
  const collect = () => page.evaluate(() => ({active:S.activeProfile, sid:S.session?.session_id,
    locked:document.querySelector('#composerBox').inert, notice:!document.querySelector('#hpb-recovery').hidden,
    transcript:document.querySelector('#msgInner').textContent.includes('Isolated test: main_recent')}));
  assert.deepEqual(await collect(), {active:'default',sid:'main_recent',locked:true,notice:true,transcript:false});
  const genBefore = await page.evaluate(() => _loadSessionGeneration);
  await row.click();
  try {
    await Promise.race([startedHealthy, new Promise((_, reject) => {
      const timer = setTimeout(() => reject(Error('Same-chat retry never reached the native loader')), 3000);
      timer.unref();
    })]);
    assert.equal((await collect()).locked, true, 'Keep the composer locked until the native retry actually loads');
  } finally { releaseHealthy(); }
  // The sidebar awaits its profile guard before entering the native loader.
  // Observe the actual recovered UI, not an idle interval before the request.
  await recovery.waitFor({state:'hidden',timeout:3000}).catch(error => {
    if (error.name !== 'TimeoutError') throw error;
  });
  await idle(page);
  const after = {...await collect(), sourceReads:healthyReads, generationDelta:(await page.evaluate(() => _loadSessionGeneration))-genBefore};
  console.log('same-row expected:', JSON.stringify({active:'default',sid:'main_recent',locked:false,notice:false,transcript:true}));
  console.log('same-row observed:', JSON.stringify(after));
  assert.deepEqual({active:after.active,sid:after.sid,locked:after.locked,notice:after.notice,transcript:after.transcript},
    {active:'default',sid:'main_recent',locked:false,notice:false,transcript:true});
  assert.ok(after.sourceReads > 0 && after.generationDelta > 0);
  assert.equal(await page.locator('#msg').inputValue(), draft);
  assert.equal(chatStarts, 0);
  const readsAfter = healthyReads;
  await row.click();
  await idle(page);
  assert.equal(healthyReads, readsAfter, 'An already healthy chat must retain the native no-reload behavior');
  console.log('PASS retry unlocks only after the actual load; ordinary same-chat clicks do not reload');
}).catch(err => {console.error(err); process.exitCode = 1;});
