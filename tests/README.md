# Verification

The Chromium suites use a real standalone WebUI server with disposable profiles, a loopback-only fake model endpoint, and test-only data. Failure, streaming, and terminal fixtures do not use a model or execute commands. Use a host OS that can run the WebUI checkout and Chromium.

Install Playwright 1.58.2 in a separate test directory and set `PLAYWRIGHT_PATH` to its absolute `node_modules/playwright` path. Install the matching Chromium with Playwright, or point `CHROMIUM_PATH` to an existing Chromium executable. Run from the extension repository:

```sh
python3 tests/run_browser.py /path/to/hermes-webui \
  --agent /path/to/hermes-agent --python /path/to/webui-env/bin/python
```

Use `--extension /path/to/unpacked/profile-buttons` to test the release package rather than the checkout. Set `HPB_SCREENSHOT_DIR` to an existing directory to save evidence. The mobile keyboard check reduces the browser viewport while the composer is focused; it does not open a native phone keyboard.

The `touch` suite injects actual Chromium touch input through DevTools Protocol (`Input.dispatchTouchEvent`), rather than invoking extension handlers or dispatching synthetic DOM events. It checks long-press reorder, ordinary tap, native swipe, edge scrolling, drop cancellation, and persistence on emulated phone and tablet viewports.

The `contrast` suite triggers the settings validation error, measures its computed text and background colors across all built-in light/dark combinations, and requires at least 4.5:1. It also checks passive profile refreshes, pruning of deleted profiles, and the visible warning about unsaved selections.

The gallery test is `node --test scripts/test-profile-buttons.mjs` after `npm ci` in the gallery checkout. It complements the real WebUI tests by injecting narrowly defined native return/failure conditions.
