'use strict';
const assert = require('node:assert/strict');
const playwright = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const engine = process.env.HPB_BROWSER || 'chromium';
assert.ok(['chromium', 'firefox'].includes(engine), `Unknown browser engine: ${engine}`);
const executablePath = engine === 'firefox' ? process.env.FIREFOX_PATH : process.env.CHROMIUM_PATH;
const launchBrowser = options => playwright[engine].launch({executablePath, ...options});
function contextOptions(options) {
  // Playwright's Firefox does not implement its Chromium/WebKit isMobile flag.
  // Keep the actual viewport, DPR and hasTouch inputs: this is a viewport/touch
  // regression check, not a physical mobile browser or OS keyboard claim.
  if (engine === 'firefox' && Object.hasOwn(options, 'isMobile')) {
    const {isMobile, ...supported} = options;
    return supported;
  }
  return options;
}
module.exports = {engine, launchBrowser, contextOptions};
