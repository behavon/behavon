import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicExternalStore, createPreferenceStore } from "./basic-external-store";

const settle = () => Promise.resolve();

describe("basic-external-store", () => {
  it("re-evaluates when the external store changes and unsubscribes on dispose", async () => {
    const store = createPreferenceStore("C");
    expect(store.subscriberCount()).toBe(0);

    const model = Behavon.createModel(BasicExternalStore, store);
    const read = Behavon.getSnapshot(model.view);
    expect(store.subscriberCount()).toBe(1);
    expect(read()).toEqual({ celsius: 20, unit: "C", displayValue: 20 });

    store.setUnit("F");
    await settle();
    expect(read()).toEqual({ celsius: 20, unit: "F", displayValue: 68 });

    model.adjustCelsius(5);
    await settle();
    expect(read()).toEqual({ celsius: 25, unit: "F", displayValue: 77 });

    model.dispose();
    expect(store.subscriberCount()).toBe(0);
  });
});
