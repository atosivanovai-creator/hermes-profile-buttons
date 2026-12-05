'use strict';
const assert = require('node:assert/strict');
const {run} = require('./fixture.cjs');
const name = '.hpb-list';
const shot = (page, screenshot) => process.env.HPB_SCREENSHOT_DIR ?
  page.screenshot({path:`${process.env.HPB_SCREENSHOT_DIR}/${screenshot}.png`,animations:'disabled'}) : Promise.resolve();
const read = page => page.locator(name).evaluate(list => {
  const nav = list.parentElement;
  const pill = list.querySelector('.hpb-button').getBoundingClientRect();
  const gear = nav.querySelector('.hpb-configure').getBoundingClientRect();
  const s = getComputedStyle(list);
  return {navHeight:nav.getBoundingClientRect().height, count:list.children.length,
    classicStrip:list.offsetHeight-list.clientHeight, overflow:list.scrollWidth-list.clientWidth,
    centers:Math.abs((pill.y+pill.height/2)-(gear.y+gear.height/2)),
    start:s.getPropertyValue('--hpb-fade-start').trim(), end:s.getPropertyValue('--hpb-fade-end').trim()};
});
async function profileSelection(page, selection) {
  await page.evaluate(selection=>{
    if (!hermesExt.storage.forExtension('profile-buttons').set('selectedProfiles',selection)) throw Error('Fixture selection did not save');
    dispatchEvent(new Event('storage'));
  },selection);
  await page.waitForFunction(selection => document.querySelectorAll('.hpb-button').length===selection.length, selection);
}
async function waitEdges(page, start, end) {
  await page.waitForFunction(([start,end]) => {
    const el = document.querySelector('.hpb-list');
    return el.classList.contains('hpb-more-start') === start && el.classList.contains('hpb-more-end') === end;
  },[start,end]);
}

run(async ({page})=>{
  const classic = await page.evaluate(()=>{
    const probe = document.createElement('div');
    probe.style.cssText='position:absolute;width:200px;height:40px;overflow-x:scroll;scrollbar-width:thin';
    const child=document.createElement('div'); child.style.width='400px'; probe.append(child); document.body.append(probe);
    const width=probe.offsetHeight-probe.clientHeight; probe.remove(); return width;
  });
  assert.ok(classic>=8, `Test requires classic browser scrollbars, got ${classic}px`);
  const names = await page.locator('.hpb-button').evaluateAll(nodes=>nodes.map(el=>el.dataset.profile));
  assert.ok(names.length>=8);
  await profileSelection(page,['default','alpha']);
  await waitEdges(page,false,false);
  const short = await read(page);
  console.log('classic scrollbar probe',classic,'px; short row',JSON.stringify(short));
  assert.equal(short.overflow,0,'Short row must fit');
  assert.equal(short.classicStrip,0,'No permanent classic scrollbar strip on a short row');
  assert.ok(short.centers<=1 && short.navHeight<=35,JSON.stringify(short));
  await page.evaluate(()=>_applyTheme('dark'));
  await shot(page,'classic-scrollbars-dark');
  await page.evaluate(()=>_applyTheme('light'));
  await shot(page,'classic-scrollbars-light');
  await page.evaluate(()=>_applyTheme('dark'));
  // The default fixture has several short names; add display-only fixtures
  // for this layout case so 1440px actually overflows at the normal width.
  const extra=['design-review', 'quality-assurance', 'weekly-planning', 'documentation-team',
    'mobile-testing', 'release-management', 'support-triage', 'research-workbench'];
  await page.route(u => u.pathname==='/api/profiles',async route=>{
    const response=await route.fetch();
    assert.equal(response.status(),200);
    const json=await response.json();
    json.profiles.push(...extra.map(name=>({name,visible:true})));
    await route.fulfill({response,json});
  });
  await page.locator('.hpb-configure').click();
  const dialog=page.locator('#hpb-config-dialog');
  await dialog.locator(`input[data-profile="${extra.at(-1)}"]`).waitFor();
  await dialog.locator('[data-action=cancel]').click();
  await dialog.waitFor({state:'detached'});
  await profileSelection(page,[...names,...extra]);
  await page.locator(name).evaluate(list=>{list.scrollLeft=0;});
  await waitEdges(page,false,true);
  const wide = await read(page);
  assert.ok(wide.count>=8 && wide.overflow>=20, JSON.stringify(wide));
  assert.equal(wide.classicStrip,0);
  assert.equal(wide.navHeight,short.navHeight,'Overflow must not change row height');
  assert.ok(wide.centers<=1 && parseFloat(wide.end)>0 && parseFloat(wide.start)===0);
  assert.equal(wide.count,19);
  assert.equal(wide.end,'24px');
  await page.mouse.move(10,10);
  assert.equal(await page.locator('.hpb-scroll-track').isVisible(),false);
  await shot(page,'desktop-overflow-edge-fade');
  await page.locator(name).hover();
  await page.locator('.hpb-scroll-thumb').waitFor({state:'visible'});
  await shot(page,'desktop-overflow-hover');
  await page.mouse.move(10,10);
  await page.locator(name).evaluate(list=>{list.scrollLeft=list.scrollWidth;});
  await waitEdges(page,true,false);
  const end=await read(page);
  assert.ok(parseFloat(end.start)>0 && parseFloat(end.end)===0);
  console.log('Overflowing desktop row',JSON.stringify({wide,end}));
  const strip = page.locator('.hpb-list');
  await page.locator('.hpb-configure').focus();
  await page.keyboard.press('ArrowLeft');
  await page.setViewportSize({width:665,height:820});
  // Give the resize observer a frame; do not press another navigation key.
  const focus = await strip.evaluate(async list => {
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const box=list.getBoundingClientRect();
    const focused=document.activeElement.getBoundingClientRect();
    return {owned:list.contains(document.activeElement),visible:focused.left>=box.left-1 && focused.right<=box.right+1};
  });
  assert.deepEqual(focus,{owned:true,visible:true}, 'Focused profile must be visible after resize, without another key');
  await page.keyboard.press('Home');
  await waitEdges(page,false,true);
  // Use the actually painted handle after WebUI's responsive sidebar and
  // composer have settled. The row can move between two raw box reads.
  await strip.hover();
  const thumb=page.locator('.hpb-scroll-thumb');
  await thumb.hover({position:{x:12,y:1}});
  const thumbRect=await thumb.boundingBox();
  const navRect=await page.locator('#hermes-profile-buttons').boundingBox();
  const from=[thumbRect.x+12,thumbRect.y+1];
  const hover=await page.evaluate(([x,y])=>{
    const track=document.querySelector('.hpb-scroll-track');
    return {hit:document.elementFromPoint(x,y)?.className, hidden:track?.hidden,
      rect:track?.getBoundingClientRect().toJSON(), fine:matchMedia('(hover:hover) and (pointer:fine)').matches};
  }, from);
  assert.equal(hover.hit,'hpb-scroll-thumb',JSON.stringify({from,hover}));
  await page.mouse.down();
  await page.mouse.move(from[0]+121,from[1],{steps:10});
  await page.mouse.up();
  const scroll=await strip.evaluate(list=>list.scrollLeft);
  assert.ok(scroll>60,`Mouse drag in the scroll strip must move the profile row: ${JSON.stringify({from,hover,scroll})}`);
  console.log('Mouse thumb and focused button after narrowing',JSON.stringify({focus,hover,scroll}));
  assert.equal((await read(page)).navHeight,navRect.height,'The draggable control does not shift the layout');
  assert.deepEqual(await page.locator('.hpb-button').evaluateAll(nodes=>nodes.map(el=>el.dataset.profile)),[...names,...extra]);
  assert.equal(await page.evaluate(()=>S.session.session_id),'main_recent');
  await shot(page,'desktop-overflow-mouse-thumb');
},{launch:{ignoreDefaultArgs:['--hide-scrollbars'],args:['--disable-features=OverlayScrollbar']}})
  .catch(err=>{console.error(err);process.exitCode=1;});
