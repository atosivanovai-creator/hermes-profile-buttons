'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const {url, scratch} = JSON.parse(fs.readFileSync(process.argv[2]));
assert.equal(new URL(url).hostname, '127.0.0.1');
const sid = 'main_recent';
const timeout = (p, msg) => Promise.race([p, new Promise((_, reject) => {
  const timer = setTimeout(() => reject(Error(msg)), 11000); timer.unref();
})]);

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    page.setDefaultTimeout(11000);
    const errors = [], stopped = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => {
      if (r.method() === 'POST' && /\/api\/chat\/(cancel|stop)$/.test(new URL(r.url()).pathname)) stopped.push(r.url());
    });
    await page.addInitScript(() => {
      const Source = EventSource;
      window.qaStreams = [];
      window.EventSource = class extends EventTarget {
        static OPEN = 1; static CLOSED = 2; static CONNECTING = 0;
        constructor(u, options) {
          super();
          this.url = String(u);
          if (!this.url.includes('api/chat/stream?')) return new Source(u, options);
          this.readyState = 1;
          window.qaStreams.push(this);
        }
        close() { this.readyState = 2; }
        emit(type, data) { this.dispatchEvent(new MessageEvent(type, {data: JSON.stringify(data)})); }
      };
    });
    let active = false;
    await page.route('**/api/chat/start', r => {
      assert.equal(r.request().postDataJSON().session_id, sid);
      active = true;
      return r.fulfill({json: {stream_id: 'qa-fixture-stream'}});
    });
    await page.route('**/api/chat/stream/status?*', r => r.fulfill({json: {active: true}}));
    // Keep the mock chat-start and the server's sidebar view consistent.
    await page.route(u => u.pathname === '/api/sessions', async r => {
      const response = await r.fetch();
      const data = await response.json();
      const source = data.sessions?.find(s => s.session_id === sid);
      if (active && source) Object.assign(source, {
        active_stream_id: 'qa-fixture-stream', is_streaming: true, has_pending_user_message: true,
      });
      await r.fulfill({response, json: data});
    });
    await page.goto(new URL(`session/${sid}`, url).href);
    if (!(await page.evaluate(() => api('/api/onboarding/status'))).completed) {
      await page.locator('#onboardingOverlay').getByRole('button', {name: 'Skip setup', exact: true}).click();
    }
    await page.locator('#onboardingOverlay').waitFor({state:'hidden'});
    await page.waitForFunction(sid => S.session?.session_id === sid && S._bootReady, sid);
    const row = page.locator(`.session-open-control[data-sid="${sid}"]`);
    await row.waitFor();
    await page.locator('#msg').fill('QA only: background stream fixture.');
    await page.evaluate(() => { void send(); });
    await page.waitForFunction(() => S.busy && S.activeStreamId === 'qa-fixture-stream' && qaStreams.some(s => s.readyState === 1));
    await page.evaluate(() => qaStreams.find(s => s.readyState === 1).emit('token', {text: 'QA simulated streaming response…'}));
    let reached, release;
    const paused = new Promise(resolve => { reached = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(u => u.pathname === '/api/session' && u.searchParams.get('session_id') === 'alpha_recent', async r => {
      reached();
      await gate;
      await r.continue();
    });
    await page.locator('.hpb-list [data-profile="alpha"]').click();
    try {
      await timeout(paused, 'No destination request');
      assert.ok(await page.evaluate(sid => S.activeProfile === 'alpha' && !!INFLIGHT[sid], sid));
      assert.ok(await page.evaluate(() => !document.querySelector('#sessionList .hpb-foreign-profile-row')));
      // When core keeps a mounted/running row, the extension cannot suppress it.
      if (await row.count()) await row.waitFor();
      if (process.env.HPB_SCREENSHOT_DIR) await page.screenshot({path: `${process.env.HPB_SCREENSHOT_DIR}/streaming-switch-in-progress.png`});
    } finally { release(); }
    await page.waitForFunction(() => S.activeProfile === 'alpha' && S.session?.session_id === 'alpha_recent' && !_loadingSessionId);

    const allProfiles = page.getByText(/Show \d+ from other profiles/);
    await allProfiles.click();
    await page.waitForFunction(() => _showAllProfiles);
    await row.waitFor();
    assert.equal(await page.evaluate(sid => _allSessions.find(s => s.session_id === sid)?.active_stream_id, sid), 'qa-fixture-stream');
    const ancestor = row.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," session-item ")][1]');
    assert.ok(await ancestor.isVisible());
    if (process.env.HPB_SCREENSHOT_DIR) await page.screenshot({path: `${process.env.HPB_SCREENSHOT_DIR}/streaming-other-profile.png`});
    assert.deepEqual(stopped, []);
    assert.equal(JSON.parse(fs.readFileSync(`${scratch}/state/sessions/${sid}.json`)).profile, 'default');
    assert.deepEqual(errors, []);
    console.log('PASS streaming source remains in flight, is not cancelled or retagged, and remains accessible through the native sidebar');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
