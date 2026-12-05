# Verification

The browser suites use a real standalone WebUI server with disposable profiles, a loopback-only fake model endpoint, and test-only data. Failure, streaming, and terminal fixtures do not use a model or execute commands. Use a host OS that can run the WebUI checkout and the selected browser.

Install Playwright in a separate test directory and set `PLAYWRIGHT_PATH` to its absolute `node_modules/playwright` path. Install matching Chromium and Firefox builds; point `CHROMIUM_PATH` and `FIREFOX_PATH` at their executables if they are outside Playwright's browser cache. The 1.5.12 checks use Playwright 1.65.2. Run from the extension repository:

```sh
python3 tests/run_browser.py /path/to/hermes-webui \
  --agent /path/to/hermes-agent --python /path/to/webui-env/bin/python
```

Use `--extension /path/to/unpacked/profile-buttons` to test the release package rather than the checkout. Set `HPB_SCREENSHOT_DIR` to an existing directory to save evidence. The mobile keyboard check reduces the browser viewport while the composer is focused; it does not open a native phone keyboard.

Chromium is the default. Set `HPB_BROWSER=firefox` for Firefox and explicitly select the supported suites:

```sh
HPB_BROWSER=firefox python3 tests/run_browser.py /path/to/hermes-webui \
  --agent /path/to/hermes-agent --python /path/to/webui-env/bin/python \
  --only recovery streaming locale layout contrast single-profile-configure \
    retry-same-chat focus-reorder only-saved-chat switch-layout \
    review-navigation review-polish superseded-load review-followup labels \
    hung-handoff final-polish long-waits
```

Firefox retains viewport, DPR and `hasTouch` settings, but cannot use Playwright's `isMobile` option. Its narrow/touch checks are not a physical mobile-browser or native-keyboard claim. The `touch` suite remains a Chromium-specific CDP test. The `classic-scrollbars` control also uses Chromium's explicit non-overlay mode: this headless Firefox build hides native scrollbars even on the control element, so it cannot establish that precondition. Both suites must pass in Chromium and are not counted as Firefox coverage. Clear diagnostic `HPB_*` case selectors before a full run. Each host must be the pinned checkout or a verified source export, not an unrelated directory assumed to contain Git metadata.

`labels` compares each short name's text Range to its container, preserves the long-name cap, and checks unchanged button widths and composer geometry across actual profile switches. It runs both themes at 1440/820/390 CSS px and DPR 1/2 without browser zoom or diagnostic CSS overlays. On 1.5.11 it reproduces the Firefox clipping regression.

The `touch` suite injects actual Chromium touch input through DevTools Protocol (`Input.dispatchTouchEvent`), rather than invoking extension handlers or dispatching synthetic DOM events. It checks long-press reorder, ordinary tap, native swipe, edge scrolling, drop cancellation, and persistence on emulated phone and tablet viewports.

The `contrast` suite triggers the settings validation error, measures its computed text and background colors across all built-in light/dark combinations, and requires at least 4.5:1. It also checks passive profile refreshes, pruning of deleted profiles, and the visible warning about unsaved selections.

The `only-saved-chat` suite fails either the messages request or the continuation when only one saved chat is eligible. `switch-layout` holds a real messages request to measure the composer and row while the destination is loading. `classic-scrollbars` verifies that Chromium reserves space for a control scrollbar, then measures short and overflowing rows in the extension.

`review-navigation` compares saved drafts on disk, delays a real rollback request across a native New Chat, and holds the source transcript while attempting keyboard input. It also checks that a new destination starts empty and can save its own draft. `classic-scrollbars` covers mouse dragging on the hover-only thumb and checks that a focused button stays in view after narrowing the viewport.

`review-polish` distinguishes a transcript HTTP 500 from confirmed missing metadata, checks the remembered chat across reload and retry, verifies the short toast and the persistent recovery note, and uses the real mouse wheel over an overflowing row. It checks that edge gestures, horizontal input, and browser zoom are not intercepted.

`superseded-load` holds the original and the newer native transcript requests separately. For both success and failure it checks the two completion orders, visibility of the source draft, the pending and recovery locks, persisted draft ownership, native reselect, and absence of chat-start requests. `HPB_NATIVE_CONTROL=1` runs the ordinary same-profile navigation comparison without loading the extension. `switch-layout` also verifies the delayed visual lock, the pending button and stable pressed state, and zero geometry changes across desktop, mobile, light/dark, tablet, and the open workspace pane.

`review-followup` checks recovery from a second failed native load, same-row recovery after a failed profile rollback, overlapping native creation and loading, stability of the hidden source pill during a switch, and visible keyboard focus on return to an overflowing row. The Node tests also check the guarded draft-restoration receipt, including a native restore that does not apply and a healthy refresh outside recovery.

The gallery test is `node --test scripts/test-profile-buttons.mjs` after `npm ci` in the gallery checkout. It complements the real WebUI tests by injecting narrowly defined native return/failure conditions.

## 1.5.13 review follow-up

`hung-handoff` holds the obsolete owned request until the replacement is usable. It checks sidebar and native New Chat replacement, trusted typing/Enter/Send while pending, independent release, the destination highlight, and a third switch before releasing a late 503. Narrow and tablet viewports use the native menu when the sidebar is collapsed. The separate `restore` case deliberately forces core's draft-suppression seam; it is a fault-injection check of the extension's guarantee, not a claim that the core condition occurs naturally. It releases the obsolete request, then verifies that the unconfirmed draft remains hidden and inert, and that native reselect restores the correct draft.

`final-polish` checks actual Shift+Tab around an overflowing toolbar, the delayed short opacity fade and immediate release, and a real five-second long wait followed by the source profile button. `HPB_HUNG_STALL_MS=30000` additionally holds the obsolete sidebar request for thirty seconds after the replacement has become usable.

The superseded-load oracle now follows the replacement's readiness, not the lifetime of the obsolete request. This explicitly replaces the former expectation that the old Promise should keep a healthy replacement locked. The dim-delay assertion changes from 350 ms to 500 ms to match the review's requested timing; the geometry and input-safety assertions remain.

Node coverage includes ordinary applied/suppressed restoration, hung sidebar/New Chat handoffs, obsolete cleanup during a third transition, and leaving a long wait. The simulated host now emits preload and creation receipts and respects load generations, matching the pinned core contract; actual browser cases remain the integration evidence.

## 1.5.14 long waits

`long-waits` holds a real request for more than five seconds, then clicks the source profile before releasing it. Cases cover the all-profiles roster, the profile POST before and after the browser cookie changes, and New Chat before and after server-side creation. Another case chooses a different profile after cancellation. An authoritative-profile 503 must keep recovery locked until a native sidebar retry succeeds. Each case checks the actual browser cookie, chat ID, restored draft, usability, visible toast, absence of chat-start requests, and stability after the obsolete response. Set `HPB_LONG_WAIT_CASE` to a case name for a focused run; unset it for acceptance.

The Node fixture can use fresh session objects on reload; object identity must follow the confirmed reloaded chat, not its pre-navigation snapshot. `HPB_UNIT_PACKAGE` can point at an exact baseline package for negative controls. These simulated checks supplement, rather than replace, the real browser/server cases. Cancellation does not undo a chat the server has already created and does not issue compensation deletions.
