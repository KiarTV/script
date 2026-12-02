# 0010: The G-key bank comes from G HUB's local websocket

Kiar wants the Macros page to switch banks when M1–M3 are pressed on the G910. The M-keys
send no keystroke, and G HUB's settings file doesn't hold the live bank.

**Decision:** read it from G HUB's agent, which serves a websocket on
`ws://127.0.0.1:9010` (subprotocol `json`, `Origin: file://`) for its own window. We only
send `GET` and `SUBSCRIBE`:
- `GET /devices/list` → the device whose `deviceModel` is `g910`;
- `GET /input/<device>/mstate` → `payload.mode` is the bank (1–3);
- `SUBSCRIBE /input/mstate/changed` → each notice names the device and carries
  `currentMstate.mode` (seen on Kiar's PC: one notice per press and per release).

`input::watch_ghub_bank` runs this on its own thread and reconnects every 5 s, so starting
before G HUB or a G HUB restart is fine. The shell keeps the last bank (`gkey_bank`) and
emits `gkey-bank`; the page's store follows it. Clicking M1–M3 on screen still switches
the view.

The paths were found in `lghub_agent.exe`; the API isn't documented and could change with
a G HUB update. Then the watcher finds nothing and the page just keeps the clicked bank.
It's localhost only and read-only: nothing is sent to the network, and no G HUB setting is
changed.

The M-keys on screen aren't lit (the real ones are G HUB's); the bank shown has a thin
outline, and an M-key pulses while a macro of its bank runs.

**Not chosen:** reading the G910 over HID++ (ADR 0007), or inferring the bank from G-key
keystrokes, which only works once a G-key is pressed.
