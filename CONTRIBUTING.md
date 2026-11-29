# Contributing

Use test profiles and chats when reporting or testing a change. Include the extension version, WebUI version, browser, and the steps to reproduce the issue. Do not upload real chat history, credentials, or configuration files.

Run `node --check assets/profile-buttons.js` and `python3 scripts/check_package.py` before submitting changes. Test profile switching and settings in a separate WebUI instance.

To test the language switch, install Playwright and Chromium and run `node tests/locale.cjs http://127.0.0.1:<port>/` against an isolated, initially unconfigured WebUI with the extension, test profiles `alpha` and `beta`, and a default profile chat at `session/main_recent`. Do not run this test against your regular WebUI.
