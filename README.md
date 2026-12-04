# Profile Buttons for Hermes WebUI

Switch profiles in one click from a row above the chat input. Each button reopens that profile’s last active WebUI chat, or its most recent non-empty chat if there is no saved one.

- Use the gear to choose which profiles appear and reorder them with the up and down buttons. You can also drag the pills with a mouse or press and hold a pill on a touch screen until it dims, then drag and release it. A quick tap still switches profiles, and a swipe scrolls the row. These settings stay in the current browser.
- Use **+ New profile** in the gear menu to open WebUI’s profile creation form.
- Supports all Hermes WebUI languages and follows the selected language without a reload.
- If a remembered chat is unavailable, the extension tries another eligible chat. If the switch cannot finish, it restores the prior profile and chat when no newer navigation has taken over.
- WebUI controls the conversations list. The profile row steps out of the way when a composer card or the terminal is open.

This is an unofficial extension for [Hermes WebUI](https://github.com/nesquena/hermes-webui), not Hermes Desktop, the Hermes dashboard, or Open WebUI.

## Install

1. Download `profile-buttons-1.5.4.zip` and `SHA256SUMS.txt` from this repository’s **Releases** page. Verify the archive with `sha256sum -c SHA256SUMS.txt`.
2. On the machine or container running WebUI, find its active state directory (`HERMES_WEBUI_STATE_DIR` if set, typically `$HERMES_HOME/webui` or `~/.hermes/webui`). Extract the `profile-buttons` directory into `<state-dir>/extensions/`.
3. Add the entry below to `installed` in `<state-dir>/extension-install-manifest.json`. Preserve the other entries. If the file does not exist, create it with `{"version": 1, "installed": {}}` first.

```json
"profile-buttons": {
  "version": "1.5.4",
  "files": [
    "README.md", "extension.json", "manifest.json",
    "assets/profile-buttons.js", "assets/profile-buttons.css", "SHA256SUMS"
  ]
}
```

4. Refresh WebUI. The buttons should appear above the chat input. This is a manual install; the ZIP is not a gallery upload.

If your WebUI already uses a custom extension directory or manifest, follow its [extension loader documentation](https://github.com/nesquena/hermes-webui/blob/master/docs/EXTENSIONS.md) and merge the bundle without replacing existing entries. Do not overwrite an existing `profile-buttons` installation blindly.

## Compatibility and data

Tested with Hermes WebUI `v0.52.732` and Chromium. Requires Hermes WebUI’s manifest loader, extension-owned browser storage, and native profile and chat navigation. Configuration uses `hermesExt.register`; the **New profile** button also needs `openProfileCreate`. Navigation relies on internal WebUI helpers that can change between releases. The extension does not run in WebUI’s enforced single-profile mode.

The extension stores your selection, button order, and last chat IDs in your browser. It uses the signed-in WebUI session and sends no data to external services. No sidecar, native host, or changes to Hermes core are required.

To disable or uninstall, open **Settings → Extensions → Profile Buttons**, then refresh. If your build lacks an uninstall button, remove only this extension’s registry entry and package directory.

<!-- repo-only -->

## Screenshots

![Profile buttons above the chat input in Hermes WebUI](docs/screenshots/profile-buttons-in-use.png)

[Desktop](docs/screenshots/desktop.png) · [Mobile](docs/screenshots/mobile.png) · [Settings](docs/screenshots/settings.png) · [Mobile with the on-screen keyboard open](docs/screenshots/mobile-keyboard-native.jpg)

See [browser verification](tests/README.md), [CHANGELOG.md](CHANGELOG.md), [CONTRIBUTING.md](CONTRIBUTING.md), and [SECURITY.md](SECURITY.md).
