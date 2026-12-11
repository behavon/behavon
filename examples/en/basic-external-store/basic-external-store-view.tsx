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
      <output aria-label="Displayed temperature" data-temperature>{`${view.displayValue}°${view.unit}`}</output>
      <p data-raw-celsius>Base Celsius: {view.celsius}°C</p>
      <button type="button" onClick={() => store.setUnit("F")}>External store: Fahrenheit (F)</button>
      <button type="button" onClick={() => store.setUnit("C")}>External store: Celsius (C)</button>
      <button type="button" onClick={() => model.adjustCelsius(5)}>+5°C</button>
      <button type="button" onClick={() => model.resetCelsius()}>Reset temperature</button>
    </section>
  );
}
