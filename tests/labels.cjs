'use strict';
const assert = require('node:assert/strict');
const {run, idle} = require('./fixture.cjs');
const {engine} = require('./browser.cjs');
const measure = page => page.locator('#hermes-profile-buttons').evaluate(nav => {
  const box = el => {const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
  return {nav:box(nav),composer:box(document.getElementById('composerBox')),zoom:visualViewport.scale,
    buttons:[...nav.querySelectorAll('.hpb-button')].map(button=>{
      const label=button.querySelector('.hpb-button-name'),range=document.createRange();range.selectNodeContents(label);
      return {name:label.textContent,button:box(button),label:box(label),text:range.getBoundingClientRect().width,
        scroll:label.scrollWidth,client:label.clientWidth,pressed:button.getAttribute('aria-pressed')};
    })};
});
const readable = (state, label) => {
  assert.equal(state.zoom,1,'Do not fix clipping by changing browser zoom');
  for(const button of state.buttons) {
    if(button.name==='long-profile-name-for-layout') {
      assert.ok(button.scroll>button.client, `${label}: genuinely long name remains capped`);
    } else {
      assert.ok(button.text<=button.label.width+0.1, `${label}: short name ${button.name} is clipped (${button.text}px text in ${button.label.width}px)`);
    }
  }
};
(async()=>{
  let count=0;
  for(const width of [1440,820,390]) for(const theme of ['dark','light']) for(const deviceScaleFactor of [1,2]) {
    const label=`${engine}/${width}/${theme}/DPR${deviceScaleFactor}`;
    await run(async ({page})=>{
      await page.evaluate(theme=>_applyTheme(theme),theme);
      await page.evaluate(()=>document.fonts.ready);
      const before=await measure(page);readable(before,label);
      assert.ok(before.buttons.length>=10,'Use actual long/overflowing fixture roster');
      const target=page.locator('.hpb-button[data-profile=alpha]');
      await target.click();await idle(page);
      await page.locator('#msgInner').getByText('Isolated test: alpha_recent',{exact:true}).waitFor();
      const after=await measure(page);readable(after,label);
      assert.equal(after.buttons.find(b=>b.name==='alpha').pressed,'true');
      assert.deepEqual(after.buttons.map(b=>b.button.width),before.buttons.map(b=>b.button.width),'Changing active indicator must not resize any button');
      for(const field of ['nav','composer'])for(const axis of ['x','y','width','height'])
        assert.ok(Math.abs(after[field][axis]-before[field][axis])<=1, `${label}: ${field}.${axis} moved`);
      await page.locator('.hpb-button[data-profile=default]').click();await idle(page);
      await page.locator('#msgInner').getByText('Isolated test: main_recent',{exact:true}).waitFor();
      readable(await measure(page),label);
      if(process.env.HPB_SCREENSHOT_DIR&&deviceScaleFactor===1)
        await page.screenshot({path:`${process.env.HPB_SCREENSHOT_DIR}/labels-${engine}-${width}-${theme}.png`,animations:'disabled'});
      console.log('PASS labels',label,'full short names, long cap, unchanged active widths and composer geometry');count++;
    },{device:{viewport:{width,height:900},deviceScaleFactor}});
  }
  assert.equal(count,12);console.log(`PASS labels matrix ${engine}: ${count}/12`);
})().catch(err=>{console.error(err);process.exitCode=1;});
