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
      assert.deepEqual(await dialog.locator('button[data-action]').allTextContents(), labels);
    };
    const english = ['Select all', 'Clear selection', '+ New profile', 'Cancel', 'Save'];
    const russian = ['Выбрать все', 'Снять все', '+ Новый профиль', 'Отмена', 'Сохранить'];
    // Independent UI expectations; compare the list with WebUI itself.
    const headings = {
      en: 'Profile buttons', it: 'Pulsanti dei profili', ja: 'プロフィールボタン',
      ru: 'Профили в полосе', es: 'Botones de perfil', de: 'Profilschaltflächen',
      zh: '个人配置按钮', 'zh-Hant': '設定檔按鈕', pt: 'Botões de perfil', ko: '프로필 버튼',
      fr: 'Boutons de profil', cs: 'Tlačítka profilů', tr: 'Profil düğmeleri',
      pl: 'Przyciski profili', vi: 'Nút hồ sơ',
    };
    assert.deepEqual((await page.evaluate(() => Object.keys(LOCALES))).sort(), Object.keys(headings).sort());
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
    for (const [code, heading] of Object.entries(headings)) {
      await useLanguage(code);
      assert.equal(await title.textContent(), heading, `Settings heading for ${code}`);
      assert.equal(await alpha.isChecked(), false, `Unsaved selection for ${code}`);
      assert.equal(await alpha.evaluate(el => document.activeElement === el), true, `Focus for ${code}`);
      const hint = await dialog.locator('#hpb-config-description').textContent();
      const buttons = await dialog.locator('button[data-action]').allTextContents();
      const move = await dialog.locator('.hpb-choice-row:has(input[data-profile="alpha"]) [data-move="up"]').getAttribute('aria-label');
      const view = {label: await label(), hint, buttons, tooltip: await alphaButton.getAttribute('title')};
      assert.ok(view.tooltip.includes('alpha'), `Profile name interpolation for ${code}`);
      assert.ok(view.label && view.hint && buttons.length === 5 && buttons.every(Boolean));
      if (code === 'en') {
        assert.deepEqual(buttons, english);
        assert.equal(move, 'Move up: alpha');
      } else {
        assert.notEqual(move, 'Move up: alpha', `Reorder button label for ${code}`);
        assert.notEqual(view.label, 'Choose which profile buttons to show', `Gear label for ${code}`);
        assert.notEqual(buttons[4], 'Save', `Save button for ${code}`);
        assert.notEqual(view.tooltip, 'Switch to profile alpha. Drag to reorder', `Tooltip for ${code}`);
      }
      if (code === 'zh') assert.equal(buttons[4], '保存');
      if (code === 'zh-Hant') assert.equal(buttons[4], '儲存');
    }
    // A future WebUI locale not shipped by the extension must fall back to English.
    await page.evaluate(() => { document.documentElement.lang = 'ar-SA'; });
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
    await status.filter({hasText: 'Could not open profile beta. Active profile: default'}).waitFor({state: 'attached'});
    await useLanguage('ru');
    assert.match(await status.textContent(), /^Не удалось открыть профиль beta\..*default$/);
    assert.deepEqual(errors, []);
    console.log(`PASS: all ${Object.keys(headings).length} WebUI locales, English fallback, retained selection and focus, reload, and live error translation.`);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
