// Settings page (PLAN.md Phase 5): one-time setup lives here, not on everyday pages.
import { invoke } from "@tauri-apps/api/core";
import { Page, Pills, Row, Section, Switch, outlineBtn } from "../macros/parts";
import { LANGS, SIZES, type Lang, type Size } from "../macros/layouts";
import { PHOTO_FILE, RUN_COLOR, useBoardPrefs } from "../macros/boardPrefs";
import { useFirstRun } from "./FirstRun";
import { useTheme, type Theme } from "./theme";
import { useNav } from "../shell/Rail";
import { Plugins } from "../plugins/Plugins";
import { StartWithWindows } from "./StartWithWindows";
import { UpdateSettings } from "./Update";

export function AppSettings() {
  const show = useFirstRun((s) => s.show);
  const { photo, lang, size, runColor, detected, set } = useBoardPrefs();
  const detectedName = LANGS.find((l) => l.value === detected)?.label ?? "";
  const { theme, set: setTheme } = useTheme();
  const { sub, goSub } = useNav();
  if (sub === "plugins") return <Plugins onBack={() => goSub(null)} />;
  return (
    <Page title="Settings">
      <Section title="Plugins" hint="Extras from Kiar's store: Discord, keyboard lights, G HUB import and G-keys.">
        <Row label="Installed plugins" hint="Turn them on or off, connect them, and pick how their keys light up.">
          <button type="button" className={outlineBtn} onClick={() => goSub("plugins")}>
            Open plugins
          </button>
        </Row>
      </Section>
      <Section title="App" hint="How it looks and starts, and keeping it up to date.">
        <Row label="Look" hint="Like Windows follows Windows' app mode.">
          <Pills<Theme>
            value={theme}
            options={[
              { value: "system", label: "Like Windows" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
            onPick={setTheme}
          />
        </Row>
        <Row label="Start with Windows" hint="Starts in the tray, so your hotkeys work right away.">
          <StartWithWindows />
        </Row>
        <UpdateSettings />
        <Row label="Logs" hint="For when something went wrong. They stay on this PC.">
          <button type="button" className={outlineBtn} onClick={() => void invoke("open_log_folder").catch(() => {})}>
            Open log folder
          </button>
        </Row>
      </Section>
      <Section title="Keyboard" hint="The keyboard on the Macros page, and how keys light up while a macro runs.">
        <Row label="Language" hint="Sets its letters.">
          <Pills<Lang | "auto">
            value={lang}
            options={[{ value: "auto", label: `Like Windows (${detectedName})` }, ...LANGS]}
            onPick={(v) => set({ lang: v })}
          />
        </Row>
        <Row label="Size" hint="Which keys it has.">
          <Pills<Size> value={size} options={SIZES} onPick={(v) => set({ size: v })} />
        </Row>
        <Row
          label="Key colour while a macro runs"
          hint="Unless the macro picks its own. A G-key on another M bank pulses yellow."
        >
          <div className="flex items-center gap-3">
            {runColor !== RUN_COLOR && (
              <button type="button" className={outlineBtn} onClick={() => set({ runColor: RUN_COLOR })}>
                Back to blue
              </button>
            )}
            <input
              type="color"
              aria-label="Key colour while a macro runs"
              value={runColor}
              onChange={(e) => set({ runColor: e.target.value })}
              className="box-border min-h-11 w-14 cursor-pointer rounded-[6px] border-2 border-off bg-surface p-1"
            />
          </div>
        </Row>
        {/* Only on a PC that has the photo: everyone else always gets the drawn keyboard. */}
        {PHOTO_FILE && (
          <Row label="Your G910 photo" hint="Only on this PC. Shown instead of the drawn keyboard.">
            <Switch on={photo} label="Show my G910 photo" onToggle={() => set({ photo: !photo })} />
          </Row>
        )}
      </Section>
      <Section title="Safety" hint="Good to know before you use macros in a game.">
        <Row label="Stop key" hint="Stops every macro at once, in any window. It can't be changed, so it always works.">
          <kbd className="rounded-[6px] border-[1.5px] border-b-4 border-ink bg-surface px-2.5 py-2 font-pixel text-[16px] leading-none">
            Pause
          </kbd>
        </Row>
        <Row
          label="Online games"
          hint="Many games forbid macros and ban accounts for them. This app doesn't hide from anti-cheat."
        >
          <button type="button" onClick={show} className={outlineBtn}>
            Show the first-start note
          </button>
        </Row>
      </Section>
    </Page>
  );
}
