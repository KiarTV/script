# 0017: Hotkeys come from Raw Input, not a keyboard hook

Kiar (2026-12-04): a 10 ms left-click macro started from G1, and then no key worked, not
G1 again, not F6, not any other macro. Hotkeys had also come and gone all day.

**Cause, reproduced:** the clicks landed on our own window, and while our WebView2 window
has focus, Windows stops calling our `WH_KEYBOARD_LL` hook (Pause sent three times: nothing
logged; same Pause with another window in front: logged). The same thing is reported for
Chromium windows in general
([dev.to write-up](https://dev.to/wudaming00/windows-silently-stops-delivering-whkeyboardll-hook-events-when-a-chromium-window-has-focus-and-bi8)).
A flood of injected mouse moves alone did not starve the hook. LL hooks are also removed
without notice when they answer late; the 5 s re-install was a patch for that.

**Decision:** `input::start_key_listener` registers a hidden message-only window for
keyboard Raw Input with `RIDEV_INPUTSINK` and reads `WM_INPUT` on its own thread. Raw Input
is posted, not waited on, so there is no timeout and nothing for Windows to remove. Tested
with the app focused and not: F6, Ctrl+F6 and Pause all arrive. Unchanged from 0003/0007:
Pause calls `stop_all` on the input thread; other keys go through a channel; keys are never
swallowed; G HUB's injected F13+ count; our own input is skipped by its `dwExtraInfo` marker,
which Raw Input passes on as `ExtraInformation`.

Details: Raw Input names Shift/Ctrl/Alt without a side, so the side comes from the scan
code (right Shift 0x36) or the E0 flag; filler events (VK 0xFF, E0 fake Shifts) are dropped.
Windows keeps one keyboard Raw Input registration per process. tao registers one when the
event loop starts and never again unless asked, so ours (made in setup) wins; tao only loses
keyboard device events, which the app doesn't use. Never call
`set_device_event_filter`: it would re-register and take the keys back.

Rejected: `RegisterHotKey` (swallows the key, no key-up for hold mode, one owner per combo);
keeping the hook plus a silence watchdog (the write-up's patch: guesses, and still deaf
while our window is focused).
