# 0042: Plugin actions take text and offer a list to pick from

Date: 2026-12-11 · Status: accepted

## Context

Kiar wants Discord's "Join a channel" on a key: you pick one voice channel and the key always
joins it. Plugin actions only took a number (`value: f64`), and a Discord channel id is an
18–19-digit snowflake that an f64 can't hold. Kiar also wants Go Live from a key.

## Decision

- **A plugin value is a number or text** (`serde_json::Value` from the SDK through the engine,
  script and host to the UI). Saved macros with `"value": 80` read the same, and older plugin
  builds still get numbers. Scripts pass text as a string: `discord.join("1100…")`. Generated code
  turns text into a Lua string with `lua_str`, and any other kind of value from a file or share
  becomes `error(...)`, never code.
- **An action can offer a list**: `"choose": "Voice channel"` in its manifest. The new call
  `choices {action}` returns `[{value, label, group}]`. The plugin key page and the plugin step
  show it as a `<select>` grouped by `group` (`ui/src/features/plugins/Choices.tsx`), and the pick's
  `value` is passed as text. The key's name gets the pick's label ("Discord: Join a channel · Gaming").
- **Discord 1.2.0** (ADR 0035):
  - `join` lists every server's voice and stage channels (`GET_GUILDS`, `GET_CHANNELS`) and joins
    with `SELECT_VOICE_CHANNEL {channel_id, force: true}`, also from another call.
  - `share_game` is a switch for Go Live of the window in front: the pid of the foreground window
    goes to `TOGGLE_SCREENSHARE`, which is undocumented. Discord only flips, so the plugin follows
    `SCREENSHARE_STATE_UPDATE` and sends the flip only when the state has to change.
  - Full screen was dropped (Kiar's call): Discord's connection can only share a program, or open
    its picker.
  - New scopes `rpc.screenshare.read/write`. Old logins keep working for everything else, and a
    silent re-login asks only for what was allowed before (now kept in `token.json`). Connect asks
    again when the login lacks the new scopes. Until then, "Share the game" says to press Connect.

## Consequences

- Unverified until Kiar tries it: whether Discord grants the screen share scopes to an app it hasn't
  approved (testers only), and whether `pid` must be a number (sent as one).
- A share that was already running when the plugin started is only known from Discord's next
  update, so the first press can be off by one (a `shortcut:` in `rpc.rs`).
- Unapproved Discord apps may see only some servers (reported as 10). The list shows what Discord gives.
