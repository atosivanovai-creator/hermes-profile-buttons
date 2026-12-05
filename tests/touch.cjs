'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const {url} = JSON.parse(fs.readFileSync(process.argv[2]));
assert.equal(new URL(url).hostname, '127.0.0.1');
const bar = '#hermes-profile-buttons';
const order = page => page.locator(`${bar} .hpb-button`).evaluateAll(nodes => nodes.map(n => n.dataset.profile));
const waitOrder = (page, names) => page.waitForFunction(names => JSON.stringify([...document.querySelectorAll('#hermes-profile-buttons .hpb-button')].map(n=>n.dataset.profile)) === JSON.stringify(names), names, {timeout: 3000});
const settled = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
  try {
    for (const [label, viewport] of [['phone portrait', {width:390,height:844}], ['tablet portrait', {width:820,height:1180}], ['phone landscape', {width:844,height:390}]]) {
      const page = await browser.newPage({viewport, isMobile:true, hasTouch:true, locale:'en-US', reducedMotion:'reduce'});
      page.setDefaultTimeout(10500);
      const errors = [];
      const switches = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('request', r => {
        if (r.method()==='POST' && new URL(r.url()).pathname==='/api/profile/switch') switches.push(r.postDataJSON());
      });
      await page.goto(new URL('session/main_recent',url).href);
      if (!(await page.evaluate(() => api('/api/onboarding/status'))).completed) {
        await page.locator('#onboardingOverlay').getByRole('button', {name:'Skip setup',exact:true}).click();
      }
      await page.locator('#onboardingOverlay').waitFor({state:'hidden'});
      await page.locator(`${bar} [aria-pressed="true"]`).waitFor();
      await page.waitForFunction(() => S._bootReady && S.session?.session_id === 'main_recent');
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints:points});
      const point = async (item, ratio=.5) => {
        const box = await item.boundingBox(); assert.ok(box);
        return {x:Math.round(box.x+box.width*ratio),y:Math.round(box.y+box.height/2),id:1};
      };
      const move = async (from,to,steps=6) => {
        for (let i=1;i<=steps;i++) await touch('touchMove',[{id:1,x:Math.round(from.x+(to.x-from.x)*i/steps),y:Math.round(from.y+(to.y-from.y)*i/steps)}]);
      };
      const tap = async item => {
        // A newly rendered active pill can precede the end of the host switch.
        // Raw CDP input provides no Playwright actionability checks.
        const name = await item.getAttribute('data-profile');
        await page.waitForFunction(name => {
          const row = document.querySelector('#hermes-profile-buttons');
          const pill = [...(row?.querySelectorAll('button[data-profile]') ?? [])].find(el => el.dataset.profile === name);
          if (!S._bootReady || _loadingSessionId || row?.getAttribute('aria-busy') !== 'false' || !pill || pill.disabled) return false;
          const r = pill.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && pill.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }, name);
        await touch('touchStart',[await point(item)]);
        await touch('touchEnd',[]);
      };
      const pill = name => page.locator(`${bar} [data-profile="${name}"]`);
      const list = page.locator(`${bar} .hpb-list`);
      const initial = await order(page);
      assert.ok(initial.length >= 10);
      const from = await point(pill('alpha'));
      const drop = await point(pill('beta'),.87);
      const expected = [...initial];
      expected.splice(expected.indexOf('alpha'),1);
      expected.splice(expected.indexOf('beta')+1,0,'alpha');

      await touch('touchStart',[from]);
      await settled(625);
      await move(from,drop);
      await touch('touchEnd',[]);
      try { await waitOrder(page,expected); }
      catch (error) { throw new Error(`${label}: holding and moving did not reorder the row; expected ${expected.join(', ')}; got ${(await order(page)).join(', ')}`, {cause:error}); }
      assert.equal(switches.length,0,'Reorder must not switch profiles');

      await page.evaluate(() => {
        window.qaTouches = [];
        for (const type of ['touchstart','touchend','touchcancel','click']) {
          document.addEventListener(type, ev=>{
            window.qaTouches.push([type,ev.target.closest('.hpb-button')?.dataset.profile,ev.cancelable]);
          },{capture:true,passive:true});
        }
      });
      await tap(pill('alpha'));
      await pill('alpha').and(page.locator('[aria-pressed="true"]')).waitFor().catch(async error => {
        throw new Error(`Tap did not activate alpha: ${JSON.stringify(await page.evaluate(() => ({events:qaTouches, active:S.activeProfile, current:S.session?.session_id, status:document.querySelector('.hpb-status')?.textContent})))}, switches=${switches.length}`, {cause:error});
      });
      await page.waitForFunction(() => S.activeProfile==='alpha' && S.session?.session_id==='alpha_recent');
      assert.equal((await page.evaluate(() => api('/api/profile/active'))).name,'alpha');
      assert.equal(switches.length,1);
      await tap(pill('default'));
      await page.waitForFunction(() => S.activeProfile==='default' && S.session?.session_id==='main_recent');
      await page.waitForFunction(() => !_loadingSessionId && document.querySelector('#hermes-profile-buttons').getAttribute('aria-busy')==='false' && !document.querySelector('#hermes-profile-buttons [data-profile="alpha"]').disabled);
      assert.equal(switches.length,2);
      console.log(`PASS ${label}: the next ordinary tap after dragging opens the correct profile and chat`);
      await page.reload();
      await waitOrder(page,expected);
      await page.waitForFunction(() => S._bootReady && S.session?.session_id === 'main_recent' && !_loadingSessionId && document.querySelector('#hermes-profile-buttons').getAttribute('aria-busy')==='false');
      assert.deepEqual(await order(page),expected);
      console.log(`PASS ${label}: reordered profiles persist across a page reload`);

      const s = await point(pill('alpha'));
      await touch('touchStart',[s]);
      await settled(625);
      assert.equal(await pill('alpha').evaluate(el=>el.classList.contains('hpb-dragging')),true,'A stationary hold must visibly arm the reorder gesture');
      await touch('touchEnd',[]);
      await settled(120);
      assert.equal(switches.length,2,'A stationary held touch must not switch profiles');
      assert.deepEqual(await order(page),expected);
      await touch('touchStart',[s]);
      await settled(625);
      await move(s,{x:s.x+32,y:s.y-65});
      await touch('touchEnd',[]);
      await settled(120);
      assert.equal(switches.length,2,'An outside drop must not switch profiles');
      assert.deepEqual(await order(page),expected);
      await touch('touchStart',[s]);
      await settled(625);
      await move(s,{x:s.x+30,y:s.y});
      await touch('touchCancel',[]);
      assert.deepEqual(await order(page),expected);
      assert.equal(switches.length,2);
      await page.waitForFunction(() => !document.querySelector('#hermes-profile-buttons.hpb-reordering'));
      console.log(`PASS ${label}: stationary hold, outside drop and touchcancel do not reorder or switch profiles`);

      if (label === 'tablet portrait') {
        await page.evaluate(() => document.addEventListener('pointerdown', event => {window.qaPen = event.pointerType;}, {capture:true,once:true}));
        const {x,y} = await point(pill('alpha'));
        const pen = (type,buttons) => cdp.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,clickCount:1,pointerType:'pen'});
        await pen('mousePressed',1);
        await pen('mouseReleased',0);
        assert.equal(await page.evaluate(() => window.qaPen), 'pen', 'test must deliver an actual browser pen pointer event');
        await page.waitForFunction(() => S.activeProfile === 'alpha' && S.session?.session_id === 'alpha_recent', null, {timeout:3000});
        assert.equal(switches.length,3,'A pen tap after cancelled touch drag must not be swallowed');
        console.log('PASS a pen tap after cancelled touch drag switches profiles');
      }

      if (label === 'phone portrait') {
        const box = await list.boundingBox();
        const start = {id:1,x:Math.floor(box.x+box.width*.76),y:Math.floor(box.y+box.height/2)};
        await list.evaluate(el=>el.scrollLeft=0);
        assert.ok(await list.evaluate(el=>el.scrollWidth>el.clientWidth));
        await touch('touchStart',[start]);
        await move(start,{x:start.x-104,y:start.y},5);
        await touch('touchEnd',[]);
        await page.waitForFunction(() => document.querySelector('#hermes-profile-buttons .hpb-list').scrollLeft>40);
        assert.deepEqual(await order(page),expected);
        assert.equal(switches.length,2);
        console.log('PASS phone portrait: immediate swipe still scrolls natively without switching or reordering');

        // Wait for Chromium's native swipe momentum before arranging the next gesture.
        await list.evaluate(el=>new Promise(resolve=>{
          let previous=el.scrollLeft, stable=0;
          function frame() {
            const x=el.scrollLeft;
            stable=x===previous?stable+1:0; previous=x;
            if(stable>=10) resolve(); else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        }));
        await list.evaluate(el=>el.scrollTo({left:0,behavior:'instant'}));
        const src = await point(pill('alpha'));
        const edge = {x:Math.round(box.x+box.width-7),y:src.y};
        assert.equal(await page.evaluate(p=>document.elementFromPoint(p.x,p.y)?.closest('.hpb-button')?.dataset.profile,src),'alpha');
        await touch('touchStart',[src]);
        await settled(625);
        assert.equal(await pill('alpha').evaluate(el=>el.classList.contains('hpb-dragging')),true);
        await move(src,edge);
        await page.waitForFunction(() => {
          const el=document.querySelector('#hermes-profile-buttons .hpb-list');
          return el.scrollLeft >= el.scrollWidth-el.clientWidth-1;
        }).catch(async error=>{
          const state=await list.evaluate(el=>({left:el.scrollLeft,max:el.scrollWidth-el.clientWidth,reorder:!!el.closest('.hpb-reordering'),bounds:el.getBoundingClientRect().toJSON()}));
          throw new Error(`Edge ${JSON.stringify(edge)} did not continue scrolling: ${JSON.stringify(state)}`,{cause:error});
        });
        await touch('touchEnd',[]);
        await waitOrder(page,[...expected.filter(name=>name!=='alpha'),'alpha']);
        assert.equal(switches.length,2);
        console.log('PASS phone portrait: dragged pill can reach the end of an overflowing row via edge scrolling');
      }
      assert.deepEqual(errors,[]);
      await page.context().close();
    }
  } finally { await browser.close(); }
})().catch(err=>{console.error(err); process.exitCode=1;});
