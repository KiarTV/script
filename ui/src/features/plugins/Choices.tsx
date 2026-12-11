// The list an action with `choose` picks from (Discord: a voice channel), grouped by heading.
// Loads once: give it `key={action}` so another action gets a fresh list.
import { useEffect, useState } from "react";
import { field } from "../macros/parts";
import { pluginApi, type Choice } from "./store";

export function ChoicePicker(props: {
  plugin: string;
  action: string;
  heading: string;
  value: string | null;
  onPick: (value: string, label: string) => void;
}) {
  const { plugin, action } = props;
  const [list, setList] = useState<Choice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    pluginApi.choices(plugin, action).then(setList, (e: unknown) => setError(String(e)));
  }, [plugin, action]);
  const groups = [...new Set((list ?? []).map((c) => c.group))];
  const known = list?.some((c) => c.value === props.value) ?? false;
  return (
    <label className="flex w-full max-w-[400px] flex-col gap-1.5 text-sm font-semibold">
      {props.heading}
      <select
        value={props.value ?? ""}
        disabled={!list}
        onChange={(e) => {
          const c = list?.find((x) => x.value === e.target.value);
          if (c) props.onPick(c.value, c.label);
        }}
        className={field}
      >
        <option value="" disabled>
          {error ? "The list didn't load" : list ? "Pick one" : "Loading…"}
        </option>
        {props.value && list && !known && <option value={props.value}>The one picked before</option>}
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {list
              ?.filter((c) => c.group === g)
              .map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      {error && <span className="font-normal text-danger">{error}</span>}
    </label>
  );
}
