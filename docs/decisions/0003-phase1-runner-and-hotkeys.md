# 0003: Phase 1 runner, hotkeys and editor model

Status: accepted (2026-11-29). Point 1: the hook is now Raw Input (ADR 0017).

1. **One low-level keyboard hook** (`WH_KEYBOARD_LL`) handles hotkeys, hold detection and
   the panic key. `tauri-plugin-global-shortcut` isn't used: hold mode needs the hook
   anyway. The hook ignores injected events (`LLKHF_INJECTED`), so the app's own key
   presses can't trigger macros. Hotkeys aren't swallowed: the key still reaches the
   focused app.
2. **The panic key sits below the engine.** The hook checks `Pause` first and calls
   `Engine::stop_all()` directly. `Hotkey::parse` rejects `Pause`, so no macro can bind it.
3. **Phase 1 runs steps natively in Rust.** Luau runs them from Phase 2. The Code tab
   shows read-only Luau from `engine::codegen`, which moves into `crates/script` in Phase 2.
4. **The trigger is shown as the HOTKEY card** in the editor. Editing it edits
   `macro.trigger`. The §4 `hotkey` step kind stays unimplemented until it has a meaning.
5. **`do` gains `left_click` and `right_click`** (at the cursor), for Auto-click and §5
   `mouse.left_click()`. `click_match` arrives with vision in Phase 2.
6. **Enabled ≠ running.** The on/off switch arms the trigger (`enabled`, saved). Running
   means currently executing. Closing the window hides it to the tray; tray → Quit exits.
7. **Ban warning in the list now** (safety rule 5), not only in Phase 5 onboarding.
8. Loops never tick faster than 10 ms. `run_macro` nests at most 8 deep. Unknown future
   step kinds load as `Unsupported` and fail with a clear error instead of breaking the file.
