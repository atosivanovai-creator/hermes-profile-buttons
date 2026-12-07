# Changelog

## 1.5.17

- Fix duplicate punctuation in recovery notices.

## 1.5.16

- Rely on native WebUI profile switching and allow its requests to settle. Keep draft protection and recovery for extension-owned chat navigation.
- Show long-wait feedback without shifting the composer; keep persistent recovery messages in the layout and restore focus after a confirmed native new chat.


## 1.5.15

- Before a superseding native New Chat releases input, confirm that its chat, the browser profile and the server's active profile agree. Keep the newer chat and stay paused with a recovery note when the profile cannot be read or confirmed. If the cookie and client label disagree, walk the ordinary native switch path through the authoritative profile and back instead of posting directly to the profile endpoint, then require the single-profile sidebar scope to agree too.
- Move the long-wait note out of flow above the profile row, so showing it moves the row by zero pixels, and cap it to the composer width.
- Clear the screen-reader switching announcement once a protected switch or recovery releases, and announce the real active profile after a draft-restoration or profile-verification recovery.
- Name the profile buttons as a usable recovery path in the long-wait and unconfirmed-profile messages, and keep all supported translations in step.

## 1.5.14

- Let the source profile button leave a long roster request, profile-switch POST, or new-chat POST without waiting for the obsolete response.
- Cancel only requests owned by Profile Buttons. Reconcile the browser profile and reload the source chat through native helpers before restoring input; a late response cannot resume the cancelled destination.
- Support choosing another profile after cancellation. Keep recovery paused when the authoritative profile cannot be confirmed, with native sidebar retry still available.

## 1.5.13

- Verify native draft restoration on every protected chat load; keep input hidden and paused if WebUI does not apply the destination draft.
- Let a newer sidebar selection or New Chat finish without waiting for an obsolete request. Keep the pending target visible and prevent late cleanup from affecting a subsequent switch.
- Explain waits longer than five seconds and allow the source profile button to leave a stalled load. Clarify why recovery pauses typing.
- Remove the extra scroll-container Tab stop and use a delayed, short fade for pending feedback, respecting reduced motion.

## 1.5.12

- Improved profile switching and recovery, with clear pending feedback that keeps the composer steady.
- Fixed clipped profile names and keyboard focus in Firefox-based browsers.

## 1.5.11

- Keep native same-chat recovery available after a subsequent failed load or a failed profile rollback. Reconfirm draft restoration before unlocking on a forced refresh while protecting input.
- Recognize completed native chat creation when another load advances the generation, without accepting a stale creation receipt. Avoid duplicate empty-chat adoption and cancel completed handoff polling.
- Keep an initially visible source profile button in place until its switch settles, even when that profile's normal visibility is off.

## 1.5.10

- Keep the composer protected when a newer native chat load takes over a profile switch. Hide drafts belonging to another session, keep recovery available after failed loads, and unlock only after a confirmed load or new chat.
- Highlight the pending profile, keep the previous button pressed until navigation settles, and dim the locked composer after a short delay without layout movement.
- Reserve the active indicator's width on every button and make the overflow fade clearer without clipping focused controls.

## 1.5.9

- Keep the remembered chat through temporary load failures and browser reloads; replace it if the server confirms the chat no longer exists.
- Explain both failures when a switch and its rollback fail, without a duplicate error toast. If rollback succeeds, show a short error toast instead.
- Let the mouse wheel scroll an overflowing profile row sideways without intercepting scrolling at its edges, horizontal gestures, or browser zoom.

## 1.5.8

- Keep drafts with the chat that owns them, including when a chat's metadata loads but its transcript fails.
- Keep the composer locked until recovery settles. Preserve a newer native New Chat if a delayed profile switch completes after it.
- Restore mouse scrolling with a hover-only thumb, and keep the focused profile button visible when the toolbar narrows.

## 1.5.7

- Restore the previous chat if the destination profile’s only saved chat cannot load.
- Keep the chat input and profile row steady while switching, without a permanent scrollbar strip.

## 1.5.6

- Keep profile preferences intact in single-profile mode or when the profile list cannot be loaded.
- Retry a failed chat from the sidebar and keep keyboard focus when another tab reorders the toolbar.

## 1.5.5

- Recover from failed chat continuations and show how to proceed when recovery fails.
- Keep the handoff hint clear, preserve preferences in single-profile mode, and improve pen, touch and keyboard controls.

## 1.5.4

- Remove unused translations and styles. No behavior changes from 1.5.3.

## 1.5.3

- Improve the contrast of settings error messages in light and dark skins.

## 1.5.2

- Press and hold a profile pill on a touch screen to drag it into a new position. A tap still switches profiles, and a swipe still scrolls the row.

## 1.5.1

- Recover from an unavailable destination chat or failed new-chat request without overriding a newer navigation.
- Reorder profiles with keyboard or touch controls in Settings, and keep touch targets at least 44 px on tablets and phones.
- Leave conversation visibility to WebUI and keep composer flyouts unobstructed.
- Throttle passive profile refreshes and discard stale references to deleted profiles.

## 1.5.0

- Support all Hermes WebUI languages and switch with the interface without a reload.

## 1.4.3

- Follow the WebUI language without reloading for supported languages.

## 1.4.2

- Reopen the last chat without fetching the chat list for every profile.

## 1.4.1

- Keep an in-progress chat out of another profile’s sidebar when **All profiles** is off. Switching profiles does not stop the running chat.

## 1.4.0

- Reopen the last active chat in the selected profile and save the draft before switching.
