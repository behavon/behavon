// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoCases as koCases } from "./ko/demo/cases";
import { demoCases as enCases } from "./en/demo/cases";
import { createDemoHost as koHost } from "./ko/demo/demo-host";
import { createDemoHost as enHost } from "./en/demo/demo-host";
import { checkGuideObservation } from "./test-utils/guide-observation";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: ReturnType<typeof koHost> | undefined;
let container: HTMLDivElement;
afterEach(async () => {
  await act(async () => host?.dispose());
  container?.remove();
  vi.useRealTimers();
});

// A hand-calculated 3 * 4 = 12 oracle, shared by neither the guide nor the model.
// No catalog count is fixed here: new registrations do not invalidate these tasks.
for (const [lang, cases, createHost, calculate, step] of [
  ["ko", koCases, koHost, "계산", "한 단계"],
  ["en", enCases, enHost, "Calculate", "One step"],
] as const) {
  describe(`${lang} guide / real host / independent arithmetic result`, () => {
    async function replay() {
      container = document.createElement("div");
      document.body.append(container);
      host = createHost(container, cases);
      await act(async () => host!.show("peano-arithmetic"));
      const buttons = container.querySelectorAll<HTMLButtonElement>("[data-case] button");
      const oneStep = [...buttons].find(button => button.textContent === step)!;
      const finish = [...buttons].find(button => button.textContent === calculate)!;
      expect(container.querySelector("[data-case] output")?.textContent).toBe("3 * 4 = ?");
      const initial = container.querySelector("[data-case] code")?.textContent;
      await act(async () => oneStep.click());
      expect(container.querySelector("[data-case] code")?.textContent).not.toBe(initial);
      await act(async () => finish.click());
      expect(oneStep.disabled).toBe(true);
      expect(finish.disabled).toBe(true);
      return readFileSync(join(dirname(fileURLToPath(import.meta.url)), lang, "peano-arithmetic/README.md"), "utf8");
    }

    function check(readme: string) {
      checkGuideObservation(container, {
        id: "peano-arithmetic", lang, stepIndex: 1, action: calculate,
        result: "3 * 4 = 12", resultSelector: "output", readme,
        hasCase: id => cases.some(item => item.id === id),
      });
    }

    it("replays the displayed task and checks its README and navigable related targets", async () => {
      check(await replay());
    });

    it("rejects a nonexistent action even when README and guide agree", async () => {
      const readme = await replay();
      const instruction = container.querySelectorAll("[data-guide] ol > li")[1]!;
      instruction.textContent = instruction.textContent!.replace(calculate, "Missing button");
      expect(() => check(readme.replaceAll(calculate, "Missing button"))).toThrow(/action/);
    });

    it("rejects a wrong result even when README and guide are changed together", async () => {
      const readme = await replay();
      const instruction = container.querySelectorAll("[data-guide] ol > li")[1]!;
      instruction.textContent = instruction.textContent!.replace("3 * 4 = 12", "3 * 4 = 13");
      expect(() => check(readme.replaceAll("3 * 4 = 12", "3 * 4 = 13"))).toThrow(/result/);
    });

    it("rejects a wrong actual result while the guide and README stay correct", async () => {
      const readme = await replay();
      container.querySelector("[data-case] output")!.textContent = "3 * 4 = 13";
      expect(() => check(readme)).toThrow(/actual result/);
    });

    it("rejects an unregistered related destination", async () => {
      const readme = await replay();
      const link = container.querySelector<HTMLAnchorElement>("[data-guide-related] a")!;
      link.dataset.caseLink = "missing-case";
      link.setAttribute("href", "#missing-case");
      expect(() => check(readme)).toThrow(/related/);
    });
  });
}

// These oracles are fixed inputs and domain rules, never values copied from a
// guide, another locale, or another invocation of the implementation.
for (const [lang, cases, createHost] of [["ko", koCases, koHost], ["en", enCases, enHost]] as const) {
  describe(`${lang} outstanding guide outcomes through the real host`, () => {
    const label = (ko: string, en: string) => lang === "ko" ? ko : en;
    let caseId: string;
    async function open(id: string) {
      caseId = id;
      container = document.createElement("div");
      document.body.append(container);
      host = createHost(container, cases);
      await act(async () => host!.show(id));
    }
    async function click(name: string, scope = "[data-case]") {
      const button = [...container.querySelectorAll<HTMLButtonElement>(`${scope} button`)]
        .find(item => item.textContent === name);
      expect(button, `${lang}: ${name}`).toBeDefined();
      await act(async () => button!.click());
    }
    function outcome(step: number, selector: string, value: string, guideValue = value) {
      const context = `${caseId}/${lang} step ${step + 1}`;
      expect(container.querySelector(`[data-case] ${selector}`)?.textContent, `${context}: actual ${selector}`).toBe(value);
      expect(container.querySelectorAll("[data-guide] ol > li")[step]?.textContent, `${context}: guide outcome`).toContain(guideValue);
    }

    it("heartbeat stop freezes both observers and restart starts a new sequence", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      await open("basic-heartbeat");
      await click(label("시작", "Start"));
      await act(async () => { vi.advanceTimersByTime(1000); });
      outcome(0, "output", "1 / 1");
      await click(label("정지", "Stop"));
      await act(async () => { vi.advanceTimersByTime(4000); });
      outcome(0, "output", "1 / 1");
      await click(label("시작", "Start"));
      await act(async () => { vi.advanceTimersByTime(1000); });
      outcome(1, "output", "1 / 1");
      await act(async () => { vi.advanceTimersByTime(1000); });
      outcome(1, "output", "2 / 2");
    });

    it("deadline approval cancels expiry and a second request replaces the previous deadline", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      await open("basic-deadline");
      await click(label("결제 요청", "Request"));
      await act(async () => { vi.advanceTimersByTime(1000); });
      await click(label("승인", "Approve"));
      await act(async () => { vi.advanceTimersByTime(4000); });
      outcome(0, "output", label("승인 완료", "Approved"));
      await click(label("결제 요청", "Request"));
      await act(async () => { vi.advanceTimersByTime(2000); });
      await click(label("결제 요청", "Request"));
      await act(async () => { vi.advanceTimersByTime(1000); });
      expect(container.querySelector("[data-case] output")?.textContent).toBe(label("승인 요청", "Pending"));
      await act(async () => { vi.advanceTimersByTime(2000); });
      outcome(1, "output", label("기한 만료", "Expired"));
    });

    it("totals distinguish the whole-data 50/60 denominator from visible-data 50/50", async () => {
      await open("selection-totals");
      await click(label("20 이동 → B", "Move 20 → B"));
      const status = () => container.querySelector("[data-case] [role='status']")!.textContent!;
      expect(status()).toContain("A · 10/60 (16.7%)");
      expect(status()).toContain("B · 50/60 (83.3%)");
      const [onlyB, visible] = container.querySelectorAll<HTMLInputElement>("[data-case] input[type='checkbox']");
      await act(async () => onlyB!.click());
      expect(status()).not.toContain("A ·");
      expect(status()).toContain("B · 50/60 (83.3%)");
      await act(async () => visible!.click());
      expect(status()).toContain("B · 50/50 (100.0%)");
      expect(status()).not.toContain("B · 50/60");
      expect(container.querySelectorAll("[data-guide] ol > li")[1]?.textContent).toContain("50/60 (83.3%)");
      expect(container.querySelectorAll("[data-guide] ol > li")[1]?.textContent).toContain("50/50 (100.0%)");
      await act(async () => visible!.click());
      await act(async () => onlyB!.click());
      await click(label("20 이동 → A", "Move 20 → A"));
      expect(status()).toContain("A · 30/60 (50.0%)");
      expect(status()).toContain("B · 30/60 (50.0%)");
    });

    it("gallery changes Alaska rank 5 to 1 and expands analytics 35 to 42 to 35 without replacing its parent", async () => {
      vi.useFakeTimers();
      await open("selection-lab");
      await click("Object Constancy");
      const bars = () => [...container.querySelectorAll<SVGGElement>("[data-original='states'] .bar")]
        .filter(item => Number(item.style.fillOpacity) > 0)
        .sort((a, b) => Number(a.getAttribute("transform")!.split(",")[1]!.slice(0, -1))
          - Number(b.getAttribute("transform")!.split(",")[1]!.slice(0, -1)));
      expect(bars()[4]?.dataset.state).toBe("AK");
      const age = container.querySelector<HTMLSelectElement>("[data-original='states'] select")!;
      await act(async () => {
        age.value = "14 to 17 Years";
        age.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await act(async () => { vi.advanceTimersByTime(800); });
      expect(bars()[0]?.dataset.state).toBe("AK");
      await click("Collapsible Tree");
      await act(async () => { vi.advanceTimersByTime(300); });
      const nodes = () => container.querySelectorAll("[data-original='tree'] [data-uid]");
      expect(nodes()).toHaveLength(35);
      const analytics = [...nodes()].find(item => item.querySelector("text")?.textContent === "analytics")!;
      expect(analytics).toBeDefined();
      await act(async () => analytics.dispatchEvent(new MouseEvent("click", { bubbles: true })));
      await act(async () => { vi.advanceTimersByTime(300); });
      expect(nodes()).toHaveLength(42);
      expect([...nodes()]).toContain(analytics);
      await act(async () => analytics.dispatchEvent(new MouseEvent("click", { bubbles: true })));
      await act(async () => { vi.advanceTimersByTime(300); });
      expect(nodes()).toHaveLength(35);
      expect([...nodes()]).toContain(analytics);
      expect(container.querySelectorAll("[data-guide] ol > li")[1]?.textContent).toContain("35→42→35");
    });

    it("hierarchy exposes totals 165, 180, 181.5 from price 150 and rates 10, 20, 21", async () => {
      await open("basic-model-hierarchy");
      for (const [step, action, total] of [
        [0, label("기본 금액 +50", "Base price +50"), "165"],
        [1, label("기본 세율 20%", "Base rate 20%"), "180"],
        [2, label("가산율 +1%", "Surcharge +1%"), "181.5"],
      ] as const) {
        await click(action);
        outcome(step, "[data-field='total-price']", total);
      }
    });

    it("memo filters to apple/apricot then berry and unrelated updates preserve revision", async () => {
      await open("basic-memo");
      await click(label("'ap'로 필터", "Filter 'ap'"));
      expect([...container.querySelectorAll("[data-case] li")].map(item => item.textContent)).toEqual(["apple", "apricot"]);
      const revision = container.querySelector("[data-revisions]")?.textContent;
      expect(revision).toBe("2");
      await click(label("무관한 상태 변경", "Change unrelated state"));
      expect(container.querySelector("[data-revisions]")?.textContent).toBe(revision);
      expect(container.querySelectorAll("[data-guide] ol > li")[0]?.textContent).toContain("apple, apricot");
      await click(label("'be'로 필터", "Filter 'be'"));
      expect([...container.querySelectorAll("[data-case] li")].map(item => item.textContent)).toEqual(["berry"]);
      expect(container.querySelectorAll("[data-guide] ol > li")[2]?.textContent).toContain("berry");
    });

    it("state resets before each batch comparison: direct 1, functional 2 at reset step 1", async () => {
      await open("basic-state");
      await click(label("증가량 2로 바꾸고 다시 시작", "Set step to 2 and restart"));
      await click(label("초기화", "Reset"));
      await click(label("일반 값 2회 호출", "Direct value twice"));
      outcome(2, "[data-count]", "1");
      await click(label("초기화", "Reset"));
      await click(label("함수형 2회 호출", "Functional twice"));
      outcome(2, "[data-count]", "2");
    });

    it("boolean laws reduce false-or-p and double-not-true to p", async () => {
      await open("boolean-simplifier");
      await click(label("끝까지", "To the end"));
      outcome(1, "output", "p");
    });

    it("editor saves Hello! as v2, blocks a locked edit, restores Hello as v3", async () => {
      await open("subject-oriented-editor");
      await click(label("내용 추가", "Append text"));
      await click(label("저장", "Save"));
      outcome(0, "[data-content]", "Hello!");
      outcome(0, "[data-version]", "v2");
      await click(label("읽기 전용 잠금", "Lock read-only"));
      await click(label("내용 추가", "Append text"));
      outcome(1, "[data-content]", "Hello!");
      expect(container.querySelector("[data-blocked]")?.textContent).toContain("edit");
      await click(label("잠금 해제", "Unlock"));
      await click(label("v1 복원", "Restore v1"));
      outcome(2, "[data-content]", "Hello");
      outcome(2, "[data-version]", "v3");
    });

    it("bank keeps both 800 balances and one committed transfer after refusal and unbinding", async () => {
      await open("role-oriented-bank");
      await click(label("저축 바인딩 (10%)", "Bind savings (10%)"));
      await click(label("이자 지급", "Apply interest"));
      const a = label("김", "Kim");
      const b = label("이", "Lee");
      const savings = label("저축", "savings");
      outcome(0, "[data-account='A-1']", `${a} (A-1): 1100 [${savings}]`, "1100");
      await click(label("역할 이체 실행", "Run role transfer"));
      outcome(1, "[data-account='A-1']", `${a} (A-1): 800 [${savings}]`, "800");
      expect(container.querySelector("[data-account='B-1']")?.textContent).toBe(`${b} (B-1): 800`);
      const limit = container.querySelector<HTMLInputElement>(`input[aria-label='${label("한도", "Limit")}']`)!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(limit, "100");
        limit.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await click(label("역할 이체 실행", "Run role transfer"));
      outcome(2, "[data-account='A-1']", `${a} (A-1): 800 [${savings}]`, "800");
      expect(container.querySelector("[data-account='B-1']")?.textContent).toBe(`${b} (B-1): 800`);
      expect(container.querySelector("[data-message]")?.textContent).toContain("transfer-failed:");
      expect(container.querySelectorAll(`[aria-label='${label("이체 이력", "Transfer history")}'] li`)).toHaveLength(1);
      await click(label("저축 해제", "Unbind savings"));
      expect(container.querySelector("[data-account='A-1']")?.textContent).toBe(`${a} (A-1): 800`);
    });

    it("interpreter refuses dup on unequal variables and fuel 1 leaves the second pair intact", async () => {
      await open("reflective-interpreter");
      await click(label("연료 10으로 실행", "Run with fuel 10"));
      outcome(0, "output", "stuck");
      outcome(0, "[data-term]", "wrap(same(k), diff(x, y))");
      expect([...container.querySelectorAll("[data-trace] li")].map(item => item.textContent))
        .toEqual(["dup @ [0]", "other @ [1]"]);
      await click(label("연료 1로 실행", "Run with fuel 1"));
      outcome(2, "output", "limit");
      outcome(2, "[data-term]", "wrap(same(k), pair(x, y))");
      expect([...container.querySelectorAll("[data-trace] li")].map(item => item.textContent)).toEqual(["dup @ [0]"]);
    });

    it("compiler installs only the determined inverse and leaves f(42) after lossy rejection", async () => {
      await open("rule-compiler");
      await click(label("f(X) → g(X) 반전", "Reverse f(X) → g(X)"));
      expect(container.querySelector("[data-rules]")?.textContent).toBe("undo");
      await click(label("대상 한 단계", "Step the target"));
      outcome(1, "[data-target]", "f(42)");
      await click(label("f(X, Y) → g(X) 반전", "Reverse f(X, Y) → g(X)"));
      expect(container.querySelector("[data-outcome]")?.textContent).toMatch(/^rejected:/);
      outcome(2, "[data-target]", "f(42)");
      expect(container.querySelector("[data-rules]")?.textContent).toBe("undo");
    });

    it("strategy preserves exhausted a when simplifying a limit body would incorrectly yield b", async () => {
      await open("strategy-language");
      await click("repeat(step)");
      const applied = (n: number) => label(`${n}번 적용`, `applied ${n} times`);
      outcome(0, "[data-original]", `success: c, ${applied(2)}`);
      await click("seq(skip, seq(apply(ab), skip))");
      outcome(1, "[data-optimized]", "apply(ab)");
      for (const selector of ["[data-original]", "[data-after]"]) {
        outcome(1, selector, `success: b, ${applied(1)}`, "success: b");
      }
      await click("limit(1, seq(skip, apply(ab)))");
      expect(container.querySelector("[data-optimized]")?.textContent).toBe("limit(succ(zero()), seq(skip(), apply(ab)))");
      for (const selector of ["[data-original]", "[data-after]"]) {
        outcome(2, selector, `exhausted: a, ${applied(0)}`, "exhausted: a");
      }
    });

    it("MVP, MVVM and MVA independently display shared 19, 20, 21 degree transitions", async () => {
      await open("mv-patterns");
      const panels = ["MVP (Passive View)", "MVVM (ViewModel)", "MVA (Adapter)"];
      const wants = lang === "ko" ? [
        ["19°C — 현재 20°C · 냉방 중", "19°C (냉방) — -1°C 낮추는 중", "목표 19°C — 실내 20°C (냉방)"],
        ["20°C — 현재 20°C · 유지 중", "20°C (대기) — 목표 도달", "목표 20°C — 실내 20°C (유지)"],
        ["21°C — 현재 20°C · 난방 중", "21°C (난방) — +1°C 높이는 중", "목표 21°C — 실내 20°C (난방)"],
      ] : [
        ["19°C — Room 20°C · Cooling", "19°C (Cool) — Lowering -1°C", "Target 19°C — Room 20°C (cool)"],
        ["20°C — Room 20°C · Holding", "20°C (Idle) — On target", "Target 20°C — Room 20°C (hold)"],
        ["21°C — Room 20°C · Heating", "21°C (Heat) — Raising +1°C", "Target 21°C — Room 20°C (heat)"],
      ];
      for (const [index, panel] of panels.entries()) {
        await click(index === 0 ? label("절전 (19°C)", "Eco (19°C)") : "+1°C", `section[aria-label='${panel}']`);
        for (const [p, expected] of wants[index]!.entries()) {
          outcome(index, `section[aria-label='${panels[p]}'] > p`, expected, `${19 + index}°C`);
        }
      }
    });
  });
}
