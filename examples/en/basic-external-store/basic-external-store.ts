import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

export type TemperatureUnit = "C" | "F";

export interface PreferenceStore {
  readonly getSnapshot: () => TemperatureUnit;
  readonly subscribe: (listener: () => void) => () => void;
  readonly setUnit: (next: TemperatureUnit) => void;
  readonly subscriberCount: () => number;
}

export function createPreferenceStore(initialUnit: TemperatureUnit = "C"): PreferenceStore {
  let unit = initialUnit;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => unit,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setUnit(next) {
      if (Object.is(unit, next)) return;
      unit = next;
      for (const listener of [...listeners]) listener();
    },
    subscriberCount: () => listeners.size,
  };
}

export interface BasicExternalStoreView {
  readonly celsius: number;
  readonly unit: TemperatureUnit;
  readonly displayValue: number;
}

export interface BasicExternalStorePort {
  view: SnapshotRootId<BasicExternalStoreView>;
  adjustCelsius: Signal<[delta: number]>;
  resetCelsius: Signal;
}

const basicExternalStorePort = Behavon.createPort<BasicExternalStorePort>({
  view: Behavon.SnapshotType(),
  adjustCelsius: Behavon.SignalType(),
  resetCelsius: Behavon.SignalType(),
});

/** Demonstrates `useSyncExternalStore` subscribing a Behavon Model to a plain external JS store. */
export const BasicExternalStore: Model<
  PreferenceStore,
  BasicExternalStoreView,
  BasicExternalStorePort
> = (store) => {
  const viewId = Behavon.useExport(basicExternalStorePort, "view");
  const unit = Behavon.useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [celsius, setCelsius] = Behavon.useState(20);
  const [, publish] = Behavon.useSnapshot(viewId);

  const displayValue = unit === "C" ? celsius : Math.round((celsius * 9) / 5 + 32);

  Behavon.useEffect(() => {
    publish({ celsius, unit, displayValue });
  }, [celsius, displayValue, publish, unit]);

  const adjustCelsius = Behavon.useCallback((delta: number) => {
    setCelsius((n) => n + delta);
  }, [setCelsius]);
  Behavon.useSignal(basicExternalStorePort, "adjustCelsius", adjustCelsius);
  Behavon.useExport(basicExternalStorePort, "adjustCelsius");

  const resetCelsius = Behavon.useCallback(() => {
    setCelsius(20);
  }, [setCelsius]);
  Behavon.useSignal(basicExternalStorePort, "resetCelsius", resetCelsius);
  Behavon.useExport(basicExternalStorePort, "resetCelsius");

  return { celsius, unit, displayValue };
};
