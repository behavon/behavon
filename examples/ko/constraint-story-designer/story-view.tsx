import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import { domains, fields, type DesignMode, type Field, type StoryDesignerPort } from "./story";

const fieldLabels: Readonly<Record<Field, string>> = {
  goal: "목표",
  method: "해결 방식",
  ending: "결말",
};

const valueLabels: Readonly<Record<string, string>> = {
  escape: "탈출",
  expose: "폭로",
  stealth: "잠입",
  bargain: "협상",
  confront: "대결",
  escaped: "탈출 성공",
  revealed: "진실 공개",
};

const modeLabels: Readonly<Record<DesignMode, string>> = {
  free: "자유 설계",
  tragic: "비극적 서사",
  optimistic: "낙관적 서사",
};

export function StoryDesignerPanel({ designer }: {
  readonly designer: TypedModelRef<StoryDesignerPort>;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(designer.view), Behavon.getSnapshot(designer.view));
  if (view === undefined) return null;

  return (
    <section>
      <fieldset>
        <legend>설계 모드 (반사적 제약 전환)</legend>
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

      {view.conflict ? <p role="alert">제약 충돌이 발생했습니다.</p> : null}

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
              const suffix = isSelected ? " [선택]" : isForced ? " [자동 확정]" : "";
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
        초기화
      </button>

      <h3>추론 이력</h3>
      <ul data-trace>
        {view.trace.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
