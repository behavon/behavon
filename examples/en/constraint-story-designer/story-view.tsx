import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import { domains, fields, type DesignMode, type Field, type StoryDesignerPort } from "./story";

const fieldLabels: Readonly<Record<Field, string>> = {
  goal: "Goal",
  method: "Method",
  ending: "Ending",
};

const valueLabels: Readonly<Record<string, string>> = {
  escape: "Escape",
  expose: "Expose",
  stealth: "Stealth",
  bargain: "Bargain",
  confront: "Confront",
  escaped: "Escaped",
  revealed: "Revealed",
};

const modeLabels: Readonly<Record<DesignMode, string>> = {
  free: "Free Design",
  tragic: "Tragic",
  optimistic: "Optimistic",
};

export function StoryDesignerPanel({ designer }: {
  readonly designer: TypedModelRef<StoryDesignerPort>;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(designer.view), Behavon.getSnapshot(designer.view));
  if (view === undefined) return null;

  return (
    <section>
      <fieldset>
        <legend>Design Mode (Reflective Constraint Switching)</legend>
        {(["free", "tragic", "optimistic"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={view.mode === mode}
            onClick={() => designer.setMode(mode)}
          >
            {modeLabels[mode]}
          </button>
        ))}
      </fieldset>

      {view.conflict ? <p role="alert">Constraint conflict detected.</p> : null}

      {fields.map((field) => {
        const info = view.fields[field];
        return (
          <fieldset key={field} data-field={field}>
            <legend>
              {fieldLabels[field]} ({info.status})
            </legend>
            {domains[field].map((value) => {
              const available = info.available.includes(value);
              const isSelected = info.selected === value;
              const isForced = info.forced === value;
              const suffix = isSelected ? " [selected]" : isForced ? " [forced]" : "";
              return (
                <button
                  key={value}
                  type="button"
                  disabled={!available && !isSelected}
                  onClick={() => (isSelected ? designer.clear(field) : designer.select(field, value))}
                >
                  {valueLabels[value] ?? value}
                  {suffix}
                </button>
              );
            })}
          </fieldset>
        );
      })}

      <button type="button" onClick={() => designer.reset()}>
        Reset
      </button>

      <h3>Inference Trace</h3>
      <ul data-trace>
        {view.trace.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
