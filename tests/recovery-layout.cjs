'use strict';
// Presentation-only check: exercise a full synthetic transcript with the
// persistent notice visible. Real recovery and focus are checked separately.
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {run}=require('./fixture.cjs');
(async()=>{
 for(const [width,height] of [[390,844],[1440,900]]){
  await run(async({page})=>{
   await page.evaluate(()=>{
    setLocale('de'); applyLocaleToDOM();
    S.messages=Array.from({length:20},(_,i)=>({role:i%2?'assistant':'user',content:`Beispiel ${i+1}: Diese Unterhaltung enthält nur synthetische Testnachrichten.`,timestamp:Date.now()/1000+i}));
    S.messages.push({role:'assistant',content:'Letzte Zeile der Testunterhaltung.',timestamp:Date.now()/1000+21});
    renderMessages();
    const note=document.getElementById('hpb-recovery');
    note.textContent='Das Profil alpha konnte nicht geöffnet und der vorherige Chat nicht wiederhergestellt werden. Wähle eine Unterhaltung oder starte einen neuen Chat. Aktives Profil: default. Die Nachrichteneingabe bleibt pausiert, bis ein Chat sicher geladen ist.';
    note.hidden=false;
    document.getElementById('composerBox').classList.add('hpb-composer-locked');
   });
   const last=page.locator('#msgInner').getByText('Letzte Zeile der Testunterhaltung.',{exact:true});await last.waitFor();
   const lastActions=page.locator('#msgInner .msg-actions').last(); assert.ok(await lastActions.count());
   await page.evaluate(()=>{const m=document.getElementById('messages');m.scrollTop=m.scrollHeight;});
   await page.waitForFunction(()=>{
    const m=document.getElementById('messages'), n=document.getElementById('hpb-recovery');
    const a=document.querySelector('#msgInner .msg-actions:last-of-type');
    return !n.hidden && m.scrollHeight>m.clientHeight && m.scrollHeight-m.scrollTop-m.clientHeight<3 && !!a;
   });
   const geometry=await page.evaluate(()=>{
    const m=document.getElementById('messages'), n=document.getElementById('hpb-recovery'), c=document.getElementById('composerBox'), inner=document.getElementById('msgInner');
    const r=e=>{let b=e.getBoundingClientRect();return {top:b.top,bottom:b.bottom,left:b.left,right:b.right,width:b.width,height:b.height};};
    const line=[...inner.querySelectorAll('.msg-body')].findLast(x=>x.textContent.includes('Letzte Zeile der Testunterhaltung.'));
    const actions=[...inner.querySelectorAll('.msg-actions')].at(-1);
    return {note:r(n),composer:r(c),scroll:r(m),line:r(line),actions:r(actions),notePosition:getComputedStyle(n).position,overflow:m.scrollHeight>m.clientHeight};
   });
   assert.equal(geometry.notePosition,'static');assert.ok(geometry.overflow);
   assert.ok(geometry.note.top>=geometry.composer.bottom-1);assert.ok(geometry.note.width<=geometry.composer.width+1);
   assert.ok(geometry.line.top>=geometry.scroll.top-1 && geometry.line.bottom<=geometry.scroll.bottom+1,'last transcript line visible');
   assert.ok(geometry.actions.top>=geometry.scroll.top-1 && geometry.actions.bottom<=geometry.scroll.bottom+1,'last action row visible');
   assert.ok(geometry.note.top>=geometry.actions.bottom,'note does not cover actions');
   if(process.env.HPB_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.HPB_SCREENSHOT_DIR,`locked-note-layout-de-${width}.png`)});
   console.log('PASS locked-note presentation on full synthetic transcript',JSON.stringify({width,...geometry}));
  },{device:{viewport:{width,height}}});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
