// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { LOLLI_PROPERTIES } from "../lolli-interpreter/properties";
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
      const input = container.querySelector<HTMLInputElement>("input[aria-label='시드']");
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
    expect(screen.texts("h3")).toContain("속성 검사 (속성마다 생성한 질의 40개)");
    // The context explanation lists the family's contexts from the code, and the four examples.
    expect(screen.text("[data-context='gamma-3'] code")).toBe("p(a), ∀Z. r(f(Z)) :- p(Z)");
    expect(screen.text("[data-context='delta-4'] code")).toBe("∀Z. q(Z)");
    expect(screen.count("[data-context]")).toBe(9);
    expect(screen.count("[data-context-examples] tbody tr")).toBe(4);

    await screen.click("질의 하나 뽑아 비교");
    expect(screen.text("[data-query-label]")).toBe("Γ#2 Δ#0 goal#39");
    expect(screen.text("[data-query-goal]")).toBe("(eq(X, a) ⊗ eq(X, b))");
    expect(screen.text("[data-interpreter]")).toBe("해 없음");
    expect(screen.text("[data-oracle]")).toBe("해 없음");
    expect(screen.text("[data-agree]")).toBe("일치");

    await screen.click("질의 하나 뽑아 비교");
    expect(screen.text("[data-query-label]")).toBe("Γ#3 Δ#1 goal#43");
    expect(screen.text("[data-query-goal]")).toBe("(∃y. p(y) & p(X))");
    expect(screen.text("[data-interpreter]")).toBe("X = a, Y = _0");
    expect(screen.text("[data-oracle]")).toBe("X = a, Y = _0");
    expect(screen.text("[data-agree]")).toBe("일치");

    await screen.click("모음 전체 비교");
    expect(screen.text("[data-family-summary]")).toBe(
      "1020개 가운데 1020개 비교, 증명 가능 207개, 불일치 0개, 끝나지 않은 질의 0개",
    );
    expect(screen.text("[data-family-run]")).toMatch(/^1번째 실행, 걸린 시간 \d+\.\d{2}초$/);
    await screen.click("모음 전체 비교");
    expect(screen.text("[data-family-run]")).toMatch(/^2번째 실행, 걸린 시간 \d+\.\d{2}초$/);

    expect(screen.properties().every((line) => line === "검사 전")).toBe(true);
    await screen.click("모든 속성 검사");
    expect(screen.properties()).toHaveLength(LOLLI_PROPERTIES.length);
    expect(screen.properties()[0]).toBe("통과 (40개, 시드 20261212)");
    expect(screen.properties().every((line) => line?.startsWith("통과 (40개, 시드 "))).toBe(true);
    expect(screen.text("[data-all-properties-run]")).toMatch(/^모든 속성 검사 1번째 실행, 걸린 시간 \d+\.\d{2}초$/);
    expect(screen.text("[data-property='exchange'] [data-property-run]")).toMatch(/^\(1번째 실행, \d+\.\d{2}초\)$/);

    await screen.typeSeed("7");
    await screen.click("시드 적용");
    expect(screen.text("[data-seed]")).toBe("7");
    expect(screen.properties().every((line) => line === "검사 전")).toBe(true);
    expect(screen.text("[data-query]")).toBeUndefined();
    await screen.click("검사", "[data-property='multiplicity']");
    expect(screen.text("[data-property='multiplicity'] output")).toBe("통과 (40개, 시드 9)");
    expect(screen.text("[data-property='multiplicity'] [data-property-run]")).toMatch(/^\(1번째 실행, \d+\.\d{2}초\)$/);
    expect(screen.text("[data-all-properties-run]")).toBeUndefined();
    await screen.click("검사", "[data-property='multiplicity']");
    expect(screen.text("[data-property='multiplicity'] [data-property-run]")).toMatch(/^\(2번째 실행, \d+\.\d{2}초\)$/);

    await screen.unmount();
  }, 30_000);
});
