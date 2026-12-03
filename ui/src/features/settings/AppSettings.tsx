// Settings page (PLAN.md Phase 5): one-time setup lives here, not on everyday pages.
import { GhubImport } from "../macros/GhubImport";
import { Page, Section, Switch, outlineBtn } from "../macros/parts";
import { PHOTO_FILE, useBoardPrefs } from "../macros/photo";
import { useFirstRun } from "./FirstRun";

export function AppSettings() {
  const show = useFirstRun((s) => s.show);
  const { photo, setPhoto } = useBoardPrefs();
  return (
    <Page title="Settings">
      <Section
        title="G-keys"
        hint="For keyboards with G-keys and Logitech G HUB. Do this once per PC: your G HUB macros come over, and G HUB learns which key to send for each G-key."
      >
        <GhubImport />
      </Section>
      {/* Only on a PC that has the photo: everyone else always gets the drawn keyboard. */}
      {PHOTO_FILE && (
        <Section
          title="Keyboard picture"
          hint="Your G910 photo is only on this PC. Turn it off to see the drawn keyboard your friends get."
        >
          <Switch on={photo} label="Show my G910 photo" onToggle={() => setPhoto(!photo)} />
        </Section>
      )}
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
