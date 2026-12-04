// Settings page (PLAN.md Phase 5): one-time setup lives here, not on everyday pages.
import { GhubImport } from "../macros/GhubImport";
import { Page, Pills, Section, Switch, outlineBtn } from "../macros/parts";
import { LANGS, SIZES, type Lang, type Size } from "../macros/layouts";
import { PHOTO_FILE, useBoardPrefs } from "../macros/boardPrefs";
import { useFirstRun } from "./FirstRun";
import { useTheme, type Theme } from "./theme";

export function AppSettings() {
  const show = useFirstRun((s) => s.show);
  const { photo, lang, size, detected, set } = useBoardPrefs();
  const detectedName = LANGS.find((l) => l.value === detected)?.label ?? "";
  const { theme, set: setTheme } = useTheme();
  return (
    <Page title="Settings">
      <Section
        title="G-keys"
        hint="For keyboards with G-keys and Logitech G HUB. Do this once per PC: your G HUB macros come over, and G HUB learns which key to send for each G-key."
      >
        <GhubImport />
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
    </Page>
  );
}
