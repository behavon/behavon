// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { ApiServerView } from "./api-server-view";
import { createApplication } from "./application";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Repeats short act() calls until the condition holds: password hashing takes no fixed time, and React renders when act() ends. */
const waitUntil = async (what: string, condition: () => boolean, limitMs = 4000) => {
  const deadline = performance.now() + limitMs;
  while (!condition()) {
    if (performance.now() > deadline) throw new Error(`Timed out after ${limitMs}ms waiting for ${what}`);
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
    });
  }
};

describe("ApiServerView", () => {
  it("dispatches register, login, and profile Signals to the Gateway Model", async () => {
    const app = createApplication();
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<ApiServerView gateway={app.gateway} />);
    });

    const responseCount = () => container.querySelectorAll("[aria-label='Response log'] li").length;
    const click = async (label: string) => {
      const btn = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
      expect(btn, label).toBeDefined();
      const before = responseCount();
      await act(async () => {
        btn?.click();
      });
      await waitUntil(`the response to "${label}" in the log`, () => responseCount() > before);
    };

    await click("My profile (GET /me)");
    expect(container.querySelector("[aria-label='Response log'] li")?.getAttribute("data-status")).toBe("401");

    await click("Sign up (POST /users)");
    const logsAfterReg = [...container.querySelectorAll("[aria-label='Response log'] li")];
    expect(logsAfterReg.at(-1)?.getAttribute("data-status")).toBe("201");

    await click("Sign in (POST /sessions)");
    expect(container.querySelector("[data-token]")?.textContent).not.toBe("(none)");

    await click("My profile (GET /me)");
    const logsAfterMe = [...container.querySelectorAll("[aria-label='Response log'] li")];
    expect(logsAfterMe.at(-1)?.getAttribute("data-status")).toBe("200");
    expect(logsAfterMe.at(-1)?.textContent).toContain("kim@example.com");

    await act(async () => root.unmount());
    app.dispose();
  }, 20_000);
});
