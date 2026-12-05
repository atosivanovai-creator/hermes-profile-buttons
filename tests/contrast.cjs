'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const {url} = JSON.parse(fs.readFileSync(process.argv[2]));
assert.equal(new URL(url).hostname, '127.0.0.1');
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:900},locale:'en-US',reducedMotion:'reduce'});
    await page.route(u => new URL(u).origin !== new URL(url).origin, r => r.abort());
    const observed = [];
    let isolated = false;
    await page.route(u => u.pathname === '/api/profiles', async r => {
      observed.push(r.request().method());
      const response = await r.fetch();
      assert.equal(response.status(),200);
      const data = await response.json();
      const hide = data.profiles.find(p => p.name==='delta');
      assert.ok(hide);
      hide.visible = false;
      if (isolated) {
        data.single_profile_mode = true;
        data.profiles = data.profiles.filter(profile => profile.name === 'default');
      }
      await r.fulfill({response,json:data});
    });
    await page.goto(new URL('session/main_recent',url).href);
    if (!(await page.evaluate(() => api('/api/onboarding/status'))).completed) {
      await page.locator('#onboardingOverlay').getByRole('button',{name:'Skip setup',exact:true}).click();
    }
    await page.locator('#onboardingOverlay').waitFor({state:'hidden'});
    await page.locator('#hermes-profile-buttons .hpb-button[aria-pressed=true]').waitFor();
    await page.waitForFunction(() => S._bootReady && S.session?.session_id==='main_recent');
    const baseline = observed.length;
    assert.ok(baseline>=1);
    await page.evaluate(async () => {
      const chat=document.getElementById('mainChat');
      const msg=document.getElementById('msg');
      for(let i=0;i<10;i++) {
        msg.blur(); msg.focus(); window.dispatchEvent(new Event('focus'));
        chat.classList.toggle('qa-test-passive-focus');
        await new Promise(resolve=>requestAnimationFrame(resolve));
      }
    });
    assert.equal(observed.length,baseline,'Repeated passive events must not refetch profiles');
    console.log(JSON.stringify({item:6,passive_cycles:10,new_profiles_requests:observed.length-baseline}));

    await page.evaluate(()=>{
      const s=hermesExt.storage.forExtension('profile-buttons');
      s.set('lastSession:delta','visible_in_full_list');
      s.set('lastSession:removed-profile','gone');
      s.set('profileOrder',['beta','removed-profile','delta','alpha','default']);
      s.set('selectedProfiles',['beta','removed-profile','alpha','default']);
    });
    await page.locator('.hpb-configure').click();
    const dialog=page.locator('#hpb-config-dialog');
    await dialog.locator('input').first().waitFor();
    const state=await page.evaluate(()=>hermesExt.storage.forExtension('profile-buttons').getAll());
    assert.equal(state['lastSession:delta'],'visible_in_full_list');
    assert.equal(state['lastSession:removed-profile'],undefined);
    assert.deepEqual(state.profileOrder,['beta','delta','alpha','default']);
    assert.deepEqual(state.selectedProfiles,['beta','alpha','default']);
    assert.equal(await dialog.locator('input[data-profile="delta"]').count(),0);
    assert.equal(observed.length,baseline+1,'Opening settings must load profiles afresh');
    console.log(JSON.stringify({item:7,removed_deleted_only:true,forced_refresh_request:1}));

    const order=await dialog.locator('.hpb-choice input').evaluateAll(nodes=>nodes.map(n=>n.dataset.profile));
    assert.deepEqual(order.slice(0,3),['beta','alpha','default']);
    assert.equal(await dialog.locator('[data-move=up]').count(),order.length);
    assert.equal(await dialog.locator('[data-move=down]').count(),order.length);
    const note=dialog.locator('.hpb-dialog-add p');
    await note.waitFor({state:'visible'});
    assert.match(await note.textContent(),/Unsaved selections will be discarded/);
    const create=dialog.locator('[data-action=create-profile]');
    const geometry=await create.evaluate(el=>({button:el.getBoundingClientRect().width,container:el.parentElement.getBoundingClientRect().width,tag:el.tagName}));
    assert.ok(geometry.button<geometry.container);
    await dialog.locator('[data-action=none]').click();
    await dialog.locator('[data-action=save]').click();
    const alert=dialog.getByRole('alert');
    await alert.waitFor();
    assert.equal(await alert.textContent(),'Select at least one profile.');
    console.log(JSON.stringify({item:9,blocked_empty:true,visible_warning:true,create_full_width:false,element:geometry.tag}));
    const contrast = await page.evaluate(() => {
      const dialog=document.querySelector('#hpb-config-dialog');
      const error=dialog.querySelector('.hpb-dialog-error');
      const context=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
      const rgba = color => {
        context.clearRect(0,0,1,1); context.fillStyle=color; context.fillRect(0,0,1,1);
        return [...context.getImageData(0,0,1,1).data];
      };
      const lum = rgb => rgb.slice(0,3).map(n=>n/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
      const report=[];
      for(const mode of ['light','dark']) for(const skin of _SKINS) {
        _applyTheme(mode); _applySkin(_skinKey(skin));
        const fg=getComputedStyle(error).color, bg=getComputedStyle(dialog).backgroundColor;
        const front=rgba(fg), back=rgba(bg);
        if(front[3]!==255||back[3]!==255) throw Error(`Unresolved alpha: ${fg} / ${bg}`);
        const L=[lum(front),lum(back)].sort((a,b)=>a-b);
        report.push({mode,skin:skin.name,fg,bg,ratio:(L[1]+.05)/(L[0]+.05)});
      }
      return report;
    });
    const failed=contrast.filter(r=>r.ratio<4.5).sort((a,b)=>a.ratio-b.ratio);
    const min=contrast.reduce((a,b)=>a.ratio<b.ratio?a:b);
    assert.ok(contrast.length >= 42,'Theme matrix is unexpectedly incomplete');
    assert.deepEqual(failed,[],`Text contrast must reach 4.5:1; lowest setting ${min.skin}/${min.mode}: ${min.ratio.toFixed(2)}:1`);
    console.log(`PASS text contrast in all ${contrast.length} light/dark theme combinations; minimum ${min.ratio.toFixed(2)}:1 (${min.skin}/${min.mode})`);
    if (process.env.HPB_SCREENSHOT_DIR) {
      for (const [mode, skin] of [['dark','catppuccin'], ['light','neon-paint']]) {
        await page.evaluate(([mode,skin]) => { _applyTheme(mode); _applySkin(skin); }, [mode,skin]);
        await dialog.screenshot({path:`${process.env.HPB_SCREENSHOT_DIR}/contrast-${skin}-${mode}.png`,animations:'disabled'});
      }
    }
    const corrections = dialog.locator('input[data-profile="alpha"]');
    await corrections.check();
    await alert.waitFor({state:'hidden',timeout:2000});
    assert.equal(await create.evaluate(el => getComputedStyle(el).textDecorationLine.includes('underline')), true,
      'New profile must read visually as an action without the host defining --link');
    await corrections.focus();
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const el = document.activeElement;
      const style = getComputedStyle(el);
      return {move: !!el.dataset.move, visible: el.matches(':focus-visible'), outline: style.outlineStyle, offset: parseFloat(style.outlineOffset)};
    });
    assert.deepEqual(ring, {move:true,visible:true,outline:'solid',offset:-2}, 'Arrow focus ring must be drawn inside the control, not clipped by the list');
    isolated = true;
    await dialog.locator('[data-action=cancel]').click();
    await page.locator('.hpb-configure').click();
    await page.locator('#hermes-profile-buttons').waitFor({state:'hidden',timeout:2000});
    assert.deepEqual(await page.evaluate(() => hermesExt.storage.forExtension('profile-buttons').getAll()), state,
      'An isolated profile response must not prune hidden preferences from the full list');
    console.log('PASS isolated profile responses preserve selected/order/last-chat storage');
  } finally { await browser.close(); }
})().catch(err=>{console.error(err); process.exitCode=1;});
