'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {launchBrowser, contextOptions} = require('./browser.cjs');
const {url} = JSON.parse(readFileSync(process.argv[2]));
const root = new URL(url);
assert.equal(root.hostname, '127.0.0.1');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const idle = page => page.waitForFunction(() => document.getElementById('hermes-profile-buttons')?.getAttribute('aria-busy') === 'false' && !_loadingSessionId && S._bootReady);

async function run(scenario, {launch = {}, device = {}, nativeOnly = false} = {}) {
  const browser = await launchBrowser(launch);
  try {
    const context = await browser.newContext(contextOptions({viewport:{width:1440,height:900},locale:'en-US', reducedMotion:'reduce', ...device}));
    await context.route(u => u.origin !== root.origin, r => r.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const assets = new Map();
    page.on('response', r => {
      const name = new URL(r.url()).pathname.split('/').at(-1);
      if (/^profile-buttons\.(js|css)$/.test(name)) assets.set(name, r);
    });
    await page.goto(new URL('session/main_recent', root).href);
    if (!(await page.evaluate(() => api('/api/onboarding/status'))).completed) {
      await page.locator('#onboardingOverlay').getByRole('button', {name:'Skip setup',exact:true}).click();
    }
    await page.locator('#onboardingOverlay').waitFor({state:'hidden'});
    if (nativeOnly) {
      await page.waitForFunction(() => S._bootReady && !_loadingSessionId);
      assert.equal(await page.locator('#hermes-profile-buttons').count(),0);
      assert.equal(assets.size,0);
    } else await idle(page);
    await page.locator('#msgInner').getByText('Isolated test: main_recent', {exact:true}).waitFor();
    for (const name of nativeOnly ? [] : ['profile-buttons.js','profile-buttons.css']) {
      const response = assets.get(name);
      assert.equal(response?.status(), 200, name);
      const bytes = await response.body();
      assert.deepEqual(bytes, readFileSync(resolve(process.argv[3], 'assets', name)));
      console.log(`HTTP runtime ${name} sha256=${hash(bytes)}`);
    }
    await scenario({page, context, root});
    await page.unrouteAll({behavior:'wait'});
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

module.exports = {run, idle};
