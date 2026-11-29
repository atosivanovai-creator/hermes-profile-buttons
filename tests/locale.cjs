'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');

async function main() {
  const base = new URL(process.argv[2]);
  assert.equal(base.hostname, '127.0.0.1', 'Run this test on an isolated, seeded WebUI only');
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH, headless: true});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}, locale: 'en-US'});
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.goto(new URL('session/main_recent', base).href);
    const get = endpoint => page.evaluate(async endpoint => (await fetch(new URL(endpoint, document.baseURI))).json(), endpoint);
    if (!(await get('api/onboarding/status')).completed) {
      await page.locator('#onboardingOverlay').getByRole('button', {name: 'Skip setup', exact: true}).click();
      await page.locator('#onboardingOverlay').waitFor({state: 'hidden'});
    }
    const useLanguage = code => page.evaluate(code => { setLocale(code); applyLocaleToDOM(); }, code);
    const nav = page.locator('#hermes-profile-buttons');
    const gear = nav.locator('.hpb-configure');
    const dialog = page.locator('#hpb-config-dialog');
    const title = dialog.locator('h2');
    const alpha = dialog.locator('input[data-profile="alpha"]');
    const alphaButton = nav.locator('button[data-profile="alpha"]');
    const status = nav.getByRole('status');
    const label = () => gear.getAttribute('aria-label');
    const assertDialog = async (heading, labels) => {
      assert.equal(await title.textContent(), heading);
      assert.deepEqual(await dialog.getByRole('button').allTextContents(), labels);
    };
    const english = ['Select all', 'Clear selection', '+ New profile', 'Cancel', 'Save'];
    const russian = ['Выбрать все', 'Снять все', '+ Новый профиль', 'Отмена', 'Сохранить'];
    await useLanguage('en');
    await gear.waitFor();
    assert.equal(await label(), 'Choose which profile buttons to show', 'English WebUI must give the extension English labels');
    assert.equal(await nav.getAttribute('aria-label'), 'Hermes profiles');
    assert.match(await alphaButton.getAttribute('title'), /^Switch to profile alpha/);
    await gear.click();
    await alpha.waitFor();
    await assertDialog('Profile buttons', english);
    await alpha.uncheck();
    await alpha.focus();
    await useLanguage('ru');
    await assertDialog('Профили в полосе', russian);
    assert.equal(await label(), 'Выбрать профили для этой полосы');
    assert.equal(await alpha.isChecked(), false);
    assert.equal(await alpha.evaluate(el => document.activeElement === el), true);
    await useLanguage('es');
    assert.match(await page.locator('html').getAttribute('lang'), /^es\b/);
    await assertDialog('Profile buttons', english);
    assert.equal(await alpha.isChecked(), false);
    await useLanguage('en');
    if (process.env.HPB_SCREENSHOT_DIR) {
      await dialog.screenshot({path: path.join(process.env.HPB_SCREENSHOT_DIR, 'settings.png')});
    }
    await dialog.getByRole('button', {name: 'Save', exact: true}).click();
    await dialog.waitFor({state: 'detached'});
    assert.equal(await alphaButton.count(), 0);
    await useLanguage('ru');
    await page.reload();
    await gear.waitFor();
    assert.match(await page.locator('html').getAttribute('lang'), /^ru\b/);
    assert.equal(await label(), 'Выбрать профили для этой полосы');
    await gear.click();
    await alpha.waitFor();
    await assertDialog('Профили в полосе', russian);
    assert.equal(await alpha.isChecked(), false);
    await dialog.getByRole('button', {name: 'Отмена', exact: true}).click();
    await dialog.waitFor({state: 'detached'});
    await useLanguage('en');
    const globalList = '**/api/sessions?all_profiles=1&sidebar_source=webui&exclude_hidden=1';
    await page.route(globalList, route => route.fulfill({status: 503, json: {error: 'Test fixture'}}));
    await nav.locator('button[data-profile="beta"]').click();
    await status.filter({hasText: 'Could not open this profile. Try again.'}).waitFor({state: 'attached'});
    await useLanguage('ru');
    assert.equal(await status.textContent(), 'Не удалось открыть профиль. Повторите попытку.');
    assert.deepEqual(errors, []);
    console.log('PASS: English and Russian follow WebUI; Spanish falls back to English; open-dialog selection, focus, reload, and live error translation work.');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
