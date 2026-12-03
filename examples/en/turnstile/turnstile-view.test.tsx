// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Turnstile } from "./turnstile";
import { TurnstileView } from "./turnstile-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("TurnstileView", () => {
  it("shows the lock, the counts, and what happened to the latest input", async () => {
    const turnstile = Behavon.createModel(Turnstile, undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<TurnstileView turnstile={turnstile} />);
      await settle();
    });
    const lock = () => container.querySelector("output")?.textContent;
    const counts = () => container.querySelector("p")?.textContent;
    const latest = () => container.querySelector("[role='status']")?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(lock()).toBe("Locked");
    expect(latest()).toBeUndefined();
    await click("Push");
    expect(lock()).toBe("Locked");
    expect(counts()).toBe("Passed: 0, coins returned: 0");
    expect(latest()).toBe("Input 1: it is locked, so nobody got through");

    await click("Insert coin");
    expect(lock()).toBe("Unlocked");
    expect(latest()).toBe("Input 2: the coin unlocked it");
    await click("Push");
    expect(lock()).toBe("Locked");
    expect(counts()).toBe("Passed: 1, coins returned: 0");
    expect(latest()).toBe("Input 3: one person passed and it locked again");

    await click("Insert coin");
    await click("Insert coin");
    expect(lock()).toBe("Unlocked");
    expect(counts()).toBe("Passed: 1, coins returned: 1");
    expect(latest()).toBe("Input 5: it was already unlocked, so the coin was returned");

    await act(async () => root.unmount());
    turnstile.dispose();
  });
});
