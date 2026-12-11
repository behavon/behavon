// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { LOLLI_PROPERTIES } from "../../ko/lolli-interpreter/properties";
import { LolliVerificationDemo } from "./verification";
import { LolliVerificationPanel } from "./verification-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

async function mount() {
  const demo = Behavon.createModel(LolliVerificationDemo, undefined);
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<LolliVerificationPanel demo={demo} />);
    await settle();
  });
  const text = (selector: string) => container.querySelector(selector)?.textContent?.trim();
  return {
    text,
    texts: (selector: string) => [...container.querySelectorAll(selector)].map((node) => node.textContent),
    count: (selector: string) => container.querySelectorAll(selector).length,
    properties: () => [...container.querySelectorAll("[data-property] output")].map((node) => node.textContent),
    async click(label: string, within?: string) {
      const scope = within === undefined ? container : container.querySelector(within);
      const btn = [...(scope?.querySelectorAll("button") ?? [])].find((b) => b.textContent === label);
      expect(btn, label).toBeDefined();
      await act(async () => {
        btn?.click();
        await settle();
      });
    },
    async typeSeed(value: string) {
      const input = container.querySelector<HTMLInputElement>("input[aria-label='Seed']");
      expect(input).not.toBeNull();
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, value);
        input?.dispatchEvent(new Event("input", { bubbles: true }));
        await settle();
      });
    },
    async unmount() {
      await act(async () => root.unmount());
      demo.dispose();
    },
  };
}

describe("LolliVerificationPanel", () => {
  // Follows the guide steps of the demo case. The whole-family comparison and the property checks run the
  // interpreter 1,020 and 1,294 times (default seed), about 1 s each alone.
  it("compares drawn queries and the whole family with the oracle, and checks the properties", async () => {
    const screen = await mount();
    expect(screen.text("[data-seed]")).toBe("20261211");
    expect(screen.texts("h3")).toContain("Property checks (40 generated queries per property)");
    // The context explanation lists the family's contexts from the code, and the four examples.
    expect(screen.text("[data-context='gamma-3'] code")).toBe("p(a), ∀Z. r(f(Z)) :- p(Z)");
    expect(screen.text("[data-context='delta-4'] code")).toBe("∀Z. q(Z)");
    expect(screen.count("[data-context]")).toBe(9);
    expect(screen.count("[data-context-examples] tbody tr")).toBe(4);

    await screen.click("Draw and compare a query");
    expect(screen.text("[data-query-label]")).toBe("Γ#2 Δ#0 goal#39");
    expect(screen.text("[data-query-goal]")).toBe("(eq(X, a) ⊗ eq(X, b))");
    expect(screen.text("[data-interpreter]")).toBe("No answers");
    expect(screen.text("[data-oracle]")).toBe("No answers");
    expect(screen.text("[data-agree]")).toBe("Agree");

    await screen.click("Draw and compare a query");
    expect(screen.text("[data-query-label]")).toBe("Γ#3 Δ#1 goal#43");
    expect(screen.text("[data-query-goal]")).toBe("(∃y. p(y) & p(X))");
    expect(screen.text("[data-interpreter]")).toBe("X = a, Y = _0");
    expect(screen.text("[data-oracle]")).toBe("X = a, Y = _0");
    expect(screen.text("[data-agree]")).toBe("Agree");

    await screen.click("Compare the whole family");
    expect(screen.text("[data-family-summary]")).toBe(
      "Compared 1020 of 1020, provable 207, disagreements 0, unfinished 0",
    );
    expect(screen.text("[data-family-run]")).toMatch(/^Run 1, took \d+\.\d{2} s$/);
    await screen.click("Compare the whole family");
    expect(screen.text("[data-family-run]")).toMatch(/^Run 2, took \d+\.\d{2} s$/);

    expect(screen.properties().every((line) => line === "Not checked")).toBe(true);
    await screen.click("Check all properties");
    expect(screen.properties()).toHaveLength(LOLLI_PROPERTIES.length);
    expect(screen.properties()[0]).toBe("Passed (40 cases, seed 20261212)");
    expect(screen.properties().every((line) => line?.startsWith("Passed (40 cases, seed "))).toBe(true);
    expect(screen.text("[data-all-properties-run]")).toMatch(/^Check all properties: run 1, took \d+\.\d{2} s$/);
    expect(screen.text("[data-property='exchange'] [data-property-run]")).toMatch(/^\(run 1, \d+\.\d{2} s\)$/);

    await screen.typeSeed("7");
    await screen.click("Apply seed");
    expect(screen.text("[data-seed]")).toBe("7");
    expect(screen.properties().every((line) => line === "Not checked")).toBe(true);
    expect(screen.text("[data-query]")).toBeUndefined();
    await screen.click("Check", "[data-property='multiplicity']");
    expect(screen.text("[data-property='multiplicity'] output")).toBe("Passed (40 cases, seed 9)");
    expect(screen.text("[data-property='multiplicity'] [data-property-run]")).toMatch(/^\(run 1, \d+\.\d{2} s\)$/);
    expect(screen.text("[data-all-properties-run]")).toBeUndefined();
    await screen.click("Check", "[data-property='multiplicity']");
    expect(screen.text("[data-property='multiplicity'] [data-property-run]")).toMatch(/^\(run 2, \d+\.\d{2} s\)$/);

    await screen.unmount();
  }, 30_000);
});
