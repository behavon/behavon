// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicPortSnapshot } from "./basic-port-snapshot";
import { BasicPortSnapshotScreen } from "./basic-port-snapshot-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicPortSnapshotScreen", () => {
  it("renders independent child snapshots and endpoint metadata", async () => {
    const model = Behavon.createModel(BasicPortSnapshot, { header: "Initial Header", body: "Initial Body" });
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicPortSnapshotScreen model={model} />));

    const revision = () => container.querySelector("output")?.textContent;
    const header = () => container.querySelector("[data-header]")?.textContent;
    const body = () => container.querySelector("[data-body]")?.textContent;
    const endpoints = () => container.querySelector("[data-endpoints]")?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(revision()).toBe("1");
    expect(header()).toBe("Header: Initial Header");
    expect(body()).toBe("Body: Initial Body");
    expect(endpoints()).toContain("applyPreset(S:0/L:1)");

    await click("Update header only");
    expect(revision()).toBe("2");
    expect(header()).toBe("Header: Updated Header");
    expect(body()).toBe("Body: Initial Body");

    await click("Update body only");
    expect(revision()).toBe("3");
    expect(header()).toBe("Header: Updated Header");
    expect(body()).toBe("Body: Updated Body");

    await click("Reset");
    expect(revision()).toBe("1");
    expect(header()).toBe("Header: Initial Header");
    expect(body()).toBe("Body: Initial Body");

    await act(async () => root.unmount());
    model.dispose();
  });
});
