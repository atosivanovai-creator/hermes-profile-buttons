# Profile Buttons for Hermes WebUI

Switch profiles in one click from a row above the chat input. Each button reopens that profile’s last active WebUI chat, or its most recent non-empty chat if there is no saved one.

- Use the gear to choose which profiles appear and reorder them with the up and down buttons. Drag with a mouse, or hold a pill for half a second on a touch screen until it dims, then drag. A tap still switches profiles, and a swipe scrolls the row. Tab enters the toolbar; use Left/Right, Home or End to move between controls and Enter or Space to activate one. These settings stay in this browser.
- Use **+ New profile** in the gear menu to open WebUI’s profile creation form.
- On an overflowing row, hover to reveal a mouse-draggable scroll thumb or use the mouse wheel to scroll sideways. At either edge the wheel returns to its normal behavior.
- Supports all Hermes WebUI languages and follows the selected language without a reload.
- If a remembered chat is unavailable, the extension tries another eligible chat. A temporary load error leaves the remembered choice intact. If the switch cannot finish, it restores the prior profile and chat when no newer navigation has taken over.
- The composer remains locked until the chat and its draft are confirmed, including when another native navigation supersedes a switch. A healthy replacement chat does not wait for an obsolete request. If loading fails, or a newer chat cannot be confirmed against the active profile, input stays paused with a note; reselect the mounted chat, use the profile buttons above the message box, or open a new chat to retry. After five seconds, a note above the row explains how to leave a slow switch without moving it. The source button can cancel an owned roster, profile-switch or new-chat request; input resumes only after native recovery confirms the source chat. Already-created empty chats are not deleted by cancellation.
- WebUI controls the conversations list. The profile row steps out of the way when a composer card or the terminal is open.

This is an unofficial extension for [Hermes WebUI](https://github.com/nesquena/hermes-webui), not Hermes Desktop, the Hermes dashboard, or Open WebUI.

## Install

1. Download `profile-buttons-1.5.15.zip` and `SHA256SUMS.txt` from this repository’s **Releases** page. Verify the archive with `sha256sum -c SHA256SUMS.txt`.
2. On the machine or container running WebUI, find its active state directory (`HERMES_WEBUI_STATE_DIR` if set, typically `$HERMES_HOME/webui` or `~/.hermes/webui`). Extract the `profile-buttons` directory into `<state-dir>/extensions/`.
3. Add the entry below to `installed` in `<state-dir>/extension-install-manifest.json`. Preserve the other entries. If the file does not exist, create it with `{"version": 1, "installed": {}}` first.

```json
"profile-buttons": {
  "version": "1.5.15",
  "files": [
    "README.md", "extension.json", "manifest.json",
    "assets/profile-buttons.js", "assets/profile-buttons.css", "SHA256SUMS"
  ]
}
```

4. Refresh WebUI. The buttons should appear above the chat input. This is a manual install; the ZIP is not a gallery upload.

If your WebUI already uses a custom extension directory or manifest, follow its [extension loader documentation](https://github.com/nesquena/hermes-webui/blob/master/docs/EXTENSIONS.md) and merge the bundle without replacing existing entries. Do not overwrite an existing `profile-buttons` installation blindly.

## Compatibility and data

Tested with Hermes WebUI `v0.52.732`, `exp-v0.52.773` and `exp-v0.52.776` in Chromium and Firefox. CDP touch gestures and forced classic scrollbars are checked in Chromium; Firefox narrow-view checks do not emulate a physical mobile browser. Requires Hermes WebUI’s manifest loader, extension-owned browser storage, and native profile and chat navigation. Configuration uses `hermesExt.register`; the **New profile** button also needs `openProfileCreate`. Navigation relies on internal WebUI helpers that can change between releases. The extension does not run in WebUI’s enforced single-profile mode.

The extension stores your selection, button order, and last chat IDs in your browser, including which chat was opened as a temporary fallback. It uses the signed-in WebUI session and sends no data to external services. No sidecar, native host, or changes to Hermes core are required.

In `extension.json`, the gallery capabilities `sessions` and `session` denote `/api/sessions` and `/api/session`. The API declaration also lists actions delegated to WebUI’s native chat, draft, and profile controls; the runtime manifest still grants only extension-owned browser storage.

To disable or uninstall, open **Settings → Extensions → Profile Buttons**, then refresh. If your build lacks an uninstall button, remove only this extension’s registry entry and package directory.

<!-- repo-only -->

## Screenshots

![Profile buttons above the chat input in Hermes WebUI](docs/screenshots/profile-buttons-in-use.png)

[Desktop](docs/screenshots/desktop.png) · [Mobile](docs/screenshots/mobile.png) · [Settings](docs/screenshots/settings.png) · [Real phone with the on-screen keyboard open (1.5.12)](https://github.com/atosivanovai-creator/hermes-webui-extensions/blob/7ad7fa318269070aa77f8d5de8c2388a3ab67c8f/review/pr-118/mobile-keyboard-native.jpg)

[1.5.12 review screenshots and measurements](https://github.com/atosivanovai-creator/hermes-webui-extensions/tree/7ad7fa318269070aa77f8d5de8c2388a3ab67c8f/review/pr-118#readme) cover switching, recovery, overflow, both themes, Firefox labels, and owner-supplied phone and Zen captures. Local install-ZIP checks passed on three pinned WebUI revisions in Chromium and Firefox; see the linked evidence for coverage and limitations.

See [browser verification](tests/README.md), [CHANGELOG.md](CHANGELOG.md), [CONTRIBUTING.md](CONTRIBUTING.md), and [SECURITY.md](SECURITY.md).
