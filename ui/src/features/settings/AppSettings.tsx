// Settings page (PLAN.md Phase 5): one-time setup lives here, not on everyday pages.
import { invoke } from "@tauri-apps/api/core";
import { Page, Pills, Section, Switch, outlineBtn } from "../macros/parts";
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
      <Section
        title="Plugins"
        hint="Extras from Kiar's store, like Discord or the lights of your keyboard. Logitech keyboards: import your G HUB macros and set up the G-keys in the Logitech plugin."
      >
        <button type="button" className={outlineBtn} onClick={() => goSub("plugins")}>
          Open plugins
        </button>
      </Section>
      <Section title="Look" hint="Light or dark. Like Windows follows the app mode in Windows' colour settings.">
        <Pills<Theme>
          value={theme}
          options={[
            { value: "system", label: "Like Windows" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
          onPick={setTheme}
        />
      </Section>
      <Section
        title="Keyboard"
        hint="How the keyboard on the Macros page looks. The language sets its letters, the size which keys it has."
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold">Language</span>
            <Pills<Lang | "auto">
              value={lang}
              options={[{ value: "auto", label: `Like Windows (${detectedName})` }, ...LANGS]}
              onPick={(v) => set({ lang: v })}
            />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold">Size</span>
            <Pills<Size> value={size} options={SIZES} onPick={(v) => set({ size: v })} />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold">Key colour while a macro runs</span>
            <span className="text-[13px] text-muted">
              The key a macro is on pulses in this colour, unless the macro picks its own. A G-key running on another M
              bank pulses yellow.
            </span>
            <div className="flex items-center gap-3">
              <input
                type="color"
                aria-label="Key colour while a macro runs"
                value={runColor}
                onChange={(e) => set({ runColor: e.target.value })}
                className="box-border min-h-11 w-14 cursor-pointer rounded-[6px] border-2 border-off bg-surface p-1"
              />
              {runColor !== RUN_COLOR && (
                <button type="button" className={outlineBtn} onClick={() => set({ runColor: RUN_COLOR })}>
                  Back to blue
                </button>
              )}
            </div>
          </div>
          {/* Only on a PC that has the photo: everyone else always gets the drawn keyboard. */}
          {PHOTO_FILE && (
            <div className="flex flex-col gap-1">
              <span className="text-[13px] font-semibold">Your G910 photo</span>
              <span className="text-[13px] text-muted">Only on this PC. While it's on, it's shown instead of the drawn keyboard.</span>
              <Switch on={photo} label="Show my G910 photo" onToggle={() => set({ photo: !photo })} />
            </div>
          )}
        </div>
      </Section>
      <Section
        title="Start with Windows"
        hint="Starts in the tray when you sign in to Windows, so your hotkeys work right away."
      >
        <StartWithWindows />
      </Section>
      <Section title="Stop key" hint="Stops every macro at once, in any window. It can't be changed, so it always works.">
        <kbd className="rounded-[6px] border-[1.5px] border-b-4 border-ink bg-surface px-2.5 py-2 font-pixel text-[16px] leading-none">
          Pause
        </kbd>
      </Section>
      <Section
        title="Online games"
        hint="Many games forbid macros in their rules, and accounts get banned for them. This app doesn't hide from anti-cheat."
      >
        <button type="button" onClick={show} className={outlineBtn}>
          Show the first-start note
        </button>
      </Section>
      <Section title="Updates" hint="New versions come on their own: a note shows when one is ready.">
        <UpdateSettings />
      </Section>
      <Section title="Logs" hint="The app's log, for when something went wrong. It stays on this PC.">
        <button type="button" className={outlineBtn} onClick={() => void invoke("open_log_folder").catch(() => {})}>
          Open log folder
        </button>
      </Section>
    </Page>
  );
}
