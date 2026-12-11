// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicExternalStore, createPreferenceStore } from "./basic-external-store";
import { BasicExternalStoreScreen } from "./basic-external-store-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicExternalStoreScreen", () => {
  it("updates when either the external preference store or the Model Signal runs", async () => {
    const store = createPreferenceStore("C");
    const model = Behavon.createModel(BasicExternalStore, store);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicExternalStoreScreen model={model} store={store} />));

    const displayed = () => container.querySelector("output")?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(displayed()).toBe("20°C");

    await click("External store: Fahrenheit (F)");
    expect(displayed()).toBe("68°F");

    await click("+5°C");
    expect(displayed()).toBe("77°F");

    await click("External store: Celsius (C)");
    expect(displayed()).toBe("25°C");

    await click("Reset temperature");
    expect(displayed()).toBe("20°C");

    await act(async () => root.unmount());
    model.dispose();
    expect(store.subscriberCount()).toBe(0);
  });
});
