# 0035: Discord mute and deafen through a plugin, on a key or as a step

Date: 2026-12-08 · Status: accepted

## Context

Kiar wanted what G HUB does on G2/G3: mute and deafen in Discord from a key, with the
real Discord connection, not a pressed shortcut. Plugins came first
([[0034-plugins-are-signed-helper-programs-from-kiars-store]]), so Discord is one.

## Decision

- `plugins/discord`: Discord's local RPC (`\.\pipe\discord-ipc-N`). "Connect" (its
  Settings button) asks Discord once to allow Kiar's Discord app, with PKCE (no client
  secret anywhere); the token is exchanged at discord.com (the plugin's only network call)
  and kept in `token.json` in the plugin's folder. A key press never shows Discord's
  "Allow?" window: without a saved login it says "press Connect first".
- Actions `mute` and `deafen` are switches: `to` none flips, true/false sets; the plugin
  answers the new state.
- **A plugin key** is a macro with `plugin_key {plugin, action}`: right-click a key on the
  board → "Discord: mute · toggle / hold". It shows on the board, not in the list or the
  editor; × deletes it. The engine calls the plugin straight from `key_event` (no script),
  one call after another on a worker thread so a hold's on/off stay in order. While the
  plugin says on, the key is steady red (`light::ON_COLOR`), on its own bank only.
- The same action is a Do step ("Use a plugin": flip, on or off) and in scripts as
  `discord.mute(on?)`. Both need the `plugins` permission.
- Discord limits an unapproved app to its owner and 50 testers: Kiar adds friends as App
  Testers in the Developer Portal.

## Update 2026-12-08: one Discord page per key, more than mute

- Right-click a key → one entry per plugin with actions ("Discord…") → the plugin's key
  page (`ui/src/features/plugins/KeyPage.tsx`): the key drawn large and lit in its colour
  when "Try it now" turns it on, then what it does, how the key works (press to switch /
  hold, or an amount), its light colour (`light` on the macro; red by default) and Connect.
  Clicking a plugin key on the board opens the same page.
- The page is built from the manifest: actions now carry `group`, `hint` and `value`
  (`{min, max, unit}`), so another plugin gets the same page without new UI.
- Discord actions: mute, push to talk (on = unmuted, best on Hold), deafen, set mic / sound
  volume, mic / sound volume up or down, noise suppression, echo cancellation, automatic
  gain, push-to-talk mode, leave the call.
- Actions that take a number get `value` all the way through: protocol (`Call::Action`),
  `PluginBackend::action`, `PluginKey.value`, the Do step and scripts
  (`discord.mic_volume(80)`; a boolean is still `to`).
- **The plugin keeps its Discord connection open.** Discord's RPC docs: voice settings an
  app changed go back to what they were when that app disconnects. One short connection per
  press (the first version) would have undone every mute at once, and logged in again on
  every press (seconds; presses queued up until one hit the 5 s limit). The plugin connects
  as soon as it starts (when Connect was done before), and connects again only when the
  pipe broke (Discord restarted), then retries once.

## Update 2026-12-08: what Kiar's timings showed

- Connect took 28 s, 24 of them Discord saying hello on a *second* connection opened just
  after the first closed. Now there is one connection (`Link` in main.rs): opened at plugin
  start, and Connect logs in on that same one.
- Presses: the app side took 0 ms; Discord took 1–635 ms to answer GET_VOICE_SETTINGS (it
  lists every audio device each time). A press no longer asks: the plugin subscribes to
  `VOICE_SETTINGS_UPDATE` and keeps Discord's settings from it and every reply, so a flip
  is one SET. A hold doesn't look anything up at all.
- Every read has a deadline (2 s for commands, 55 s for the "Allow?" window, 30 s for
  hello) via `PeekNamedPipe`, so a stuck Discord can't hang the plugin.

## Update 2026-12-08: changes go out without waiting, as Elgato's plugin does

- The second log: hello 18 ms, login 197 ms, the app side 0 ms, but each SET took Discord
  17–446 ms to answer, and the press waited for it. Discord's own time, not ours.
- How others do it: Elgato's Stream Deck Discord plugin (Fred Emmott's, `DiscordClient.cpp`)
  keeps one connection, follows `VOICE_SETTINGS_UPDATE`, and sends `SET_VOICE_SETTINGS`
  with `callAndForget`: it never waits for the answer. The key's state comes from what it
  sent and the updates.
- Ours now does the same (`Rpc::set`): the press returns as soon as the change is written,
  the light shows what was asked. Discord's answer is read at the next press. A refusal
  ("locked by another app") drops the guess, so the next press asks Discord again. While
  changes are unanswered, older updates are ignored, so quick presses can't flip twice.
- How fast Discord itself mutes is still up to Discord; only the waiting is gone.

## Consequences

- Muting in Discord itself reaches the plugin as an update (read only at the next press until
  1.2.3, see the last update below).
- The app's `CLIENT_ID` is Kiar's Discord Application ID, compiled into the signed plugin.
- While the plugin runs it holds Discord's voice-settings lock: another app (a Stream Deck
  plugin) can't change them at the same time. When Macro tool closes, Discord puts back what
  the plugin changed.
- Not done: switching mic or headset device, one person's volume. Joining a channel and
  sharing the game came in 1.2.0 (ADR 0042).

## Update 2026-12-14: an "on" plugin key looks like a running macro

Kiar: steady plain red wasn't something he asked for, and it should be one general rule, not
per action. A plugin key that's on (muted, live, any switch) now pulses in its colour, the
app's run colour by default, other bank in yellow: exactly like a running macro
(`refresh_lights`). `light::ON_COLOR` is gone; the key page saves a colour only when it
differs from the run colour. Keys made before keep the red they saved: pick a colour on
their key page.

## Update 2026-12-14 (later): plugin keys get their own light, steady red by default

Kiar: mute and deafen should simply light in a chosen colour while on; red by default for
Discord; for every plugin he can change the colour and the animation, the default included.
This replaces the "looks like a running macro" update above.

- A plugin key that's on is lit in its own light, else its plugin's, else steady red
  (`light::PLUGIN_ON`). `Light` got `pulse` (plugin keys only): true pulses, false is
  steady, missing = the plugin's.
- Settings → Plugins: each plugin with a switch action has "Keys that are on" (colour +
  Steady / Pulse). Kept on this PC (`boardPrefs.pluginLight`, like the run colour) and sent
  to the engine (`set_plugin_light`) at start and on change.
- The key page saves only what differs from the plugin's light, so changing the plugin's
  default changes every key that didn't pick its own.
- One rule for every plugin; the built-in default (steady red) is Claude's choice for all of
  them, not only Discord. A different default per plugin would come from its manifest.
- Not done: the drawn key on the key page doesn't animate the pulse, and the board on screen
  still doesn't show plugin keys that are on.

## Update 2026-12-25: the light follows Discord without a press

Leaving a call ends the share, but the plugin read that only at the next press, and that press
failed ("join a voice channel first"), so the key stayed red. Discord 1.2.3 reads the connection
every 250 ms and sends a `switch` event (`{action, on}`) when mute, deafen or the share changes;
the engine lights every key on that action to match (`set_plugin_switch`). Discord closed = all off.
Needs both the new app and the new plugin. The other switches still update only on a press.
