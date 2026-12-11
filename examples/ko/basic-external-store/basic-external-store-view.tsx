import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicExternalStorePort, PreferenceStore } from "./basic-external-store";

export function BasicExternalStoreScreen({
  model,
  store,
}: {
  readonly model: TypedModelRef<BasicExternalStorePort>;
  readonly store: PreferenceStore;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  return (
    <section>
      <output aria-label="표시 온도" data-temperature>{`${view.displayValue}°${view.unit}`}</output>
      <p data-raw-celsius>기준 섭씨: {view.celsius}°C</p>
      <button type="button" onClick={() => store.setUnit("F")}>외부 스토어: 화씨(F)</button>
      <button type="button" onClick={() => store.setUnit("C")}>외부 스토어: 섭씨(C)</button>
      <button type="button" onClick={() => model.adjustCelsius(5)}>+5°C</button>
      <button type="button" onClick={() => model.resetCelsius()}>온도 초기화</button>
    </section>
  );
}
