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

## Consequences

- Muting in Discord itself, or from a script, isn't seen: the red light can be stale until
  the next key press (each press reads Discord's state first, so it corrects itself).
- The app's `CLIENT_ID` is Kiar's Discord Application ID, compiled into the signed plugin.
