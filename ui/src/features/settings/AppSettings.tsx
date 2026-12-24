// Settings page (PLAN.md Phase 5): one-time setup lives here, not on everyday pages.
import { invoke } from "@tauri-apps/api/core";
import { Page, Pills, Row, Section, Switch, outlineBtn } from "../macros/parts";
import { LANGS, SIZES, type Lang, type Size } from "../macros/layouts";
import { PHOTO_FILE, RUN_COLOR, useBoardPrefs } from "../macros/boardPrefs";
import { useTheme, type Theme } from "./theme";
import { useNav } from "../shell/Rail";
import { Plugins } from "../plugins/Plugins";
import { StartWithWindows } from "./StartWithWindows";
import { UpdateSettings } from "./Update";

export function AppSettings() {
  const { photo, lang, size, runColor, detected, set } = useBoardPrefs();
  const detectedName = LANGS.find((l) => l.value === detected)?.label ?? "";
  const { theme, set: setTheme } = useTheme();
  const { sub, goSub } = useNav();
  if (sub === "plugins") return <Plugins onBack={() => goSub(null)} />;
  return (
    <Page title="Settings">
      <Section title="Plugins">
        <Row label="Installed plugins">
          <button type="button" className={outlineBtn} onClick={() => goSub("plugins")}>
            Open plugins
          </button>
        </Row>
      </Section>
      <Section title="App">
        <Row label="Look">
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
        <Row label="Start with Windows">
          <StartWithWindows />
        </Row>
        <UpdateSettings />
        <Row label="Logs">
          <button type="button" className={outlineBtn} onClick={() => void invoke("open_log_folder").catch(() => {})}>
            Open log folder
          </button>
        </Row>
      </Section>
      <Section title="Keyboard">
        <Row label="Language">
          <Pills<Lang | "auto">
            value={lang}
            options={[{ value: "auto", label: `Like Windows (${detectedName})` }, ...LANGS]}
            onPick={(v) => set({ lang: v })}
          />
        </Row>
        <Row label="Size">
          <Pills<Size> value={size} options={SIZES} onPick={(v) => set({ size: v })} />
        </Row>
        <Row
          label="Key colour while a macro runs"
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
          <Row label="Your G910 photo">
            <Switch on={photo} label="Show my G910 photo" onToggle={() => set({ photo: !photo })} />
          </Row>
        )}
      </Section>
      <Section title="Safety">
        <Row label="Stop key" hint="Stops every macro, in any window.">
          <kbd className="rounded-[6px] border-[1.5px] border-b-4 border-ink bg-surface px-2.5 py-2 font-pixel text-[16px] leading-none">
            Pause
          </kbd>
        </Row>
      </Section>
    </Page>
  );
}
