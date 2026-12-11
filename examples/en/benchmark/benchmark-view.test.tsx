// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BenchmarkView } from "./benchmark-view";
import { compare } from "./analysis";
import { BenchmarkController } from "./runner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("BenchmarkView", () => {
  it("runs all seven scenarios with live progress and renders comparison tables", async () => {
    const controller = Behavon.createModel(BenchmarkController, {
      pureOperations: 60,
      highFreqOperations: 60,
      isolatedPanels: 15,
      isolatedOperations: 30,
      fanoutPanels: 40,
      fanoutOperations: 20,
      arrayRows: 50,
      arrayOperations: 20,
      txOperations: 25,
      reactCards: 30,
      reactOperations: 15,
      yieldEvery: 20,
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<BenchmarkView controller={controller} />));

    const choices = container.querySelectorAll("button[aria-describedby]");
    expect(choices).toHaveLength(21);
    for (const choice of choices) {
      const hint = document.getElementById(choice.getAttribute("aria-describedby")!);
      expect(choice.contains(hint)).toBe(true);
      expect(hint?.textContent?.trim().length).toBeGreaterThan(10);
      expect(choice.querySelector("strong")?.id).toBe(choice.getAttribute("aria-labelledby"));
    }
    expect(container.querySelectorAll("label[for]")).toHaveLength(2);
    expect(container.querySelector("details summary")).toBeTruthy();

    const button = container.querySelector<HTMLButtonElement>("[data-run-all]")!;
    await act(async () => {
      button.click();
      for (let i = 0; i < 300; i++) {
        await new Promise(resolve => setTimeout(resolve, 20));
        if (!Behavon.getSnapshot(controller.view)()?.running) break;
      }
    });
    expect(container.querySelector("[role=alert]")?.textContent).toBeUndefined();
    const tables = container.querySelectorAll("table");
    expect(tables).toHaveLength(21);
    expect(container.querySelectorAll("[data-distribution]")).toHaveLength(21);
    expect(container.querySelector("#repeat option[value='101']")).toBeTruthy();
    expect(container.querySelector("[data-distribution]")?.textContent).toContain("p99");
    expect(container.querySelectorAll("[data-analysis]")).toHaveLength(21);
    expect(container.querySelector("[data-overview]")?.textContent).toContain("6A");
    expect(container.querySelectorAll("aside > div")).toHaveLength(3);
    const results = Behavon.getSnapshot(controller.view)()!.results;
    const base = results["pure-updates/A"]!;
    const timed = (...times: number[]) => base.measurements.map((m,i) => ({ ...m, totalMs: times[i] }));
    const sample = { ...base, repeats: 3, measurements: timed(4, 1, 2),
      samples: [timed(4, 1, 2), timed(1, 2, 2), timed(5, 1, 2)] };
    expect(compare(sample).message).toContain("4.00×");
    expect(compare(sample).first?.library).toBe("Zustand");
    expect(compare(sample).overlap).toBe(true);
    expect(compare({ ...base, measurements: timed(1, 1, 1) }).first).toBeUndefined();
    expect(compare({ ...base, measurements: timed(0, 1, 2) }).first).toBeUndefined();
    sample.measurements[0].valid = false;
    expect(compare(sample).first).toBeUndefined();
    for (const v of ["A", "B", "C"] as const) {
      const cards = results[`react-e2e/${v}`]!;
      for (const m of cards.measurements) {
        expect(m.unrelated).toBe(0);
        expect(m.renders).toBe(15);
      }
    }
    expect(document.body.querySelectorAll(":scope > div[hidden]")).toHaveLength(0);
    for (const table of tables) {
      expect(table.querySelectorAll("tbody tr")).toHaveLength(3);
      expect(table.textContent).toContain("Redux Toolkit");
      expect(table.textContent).not.toContain("FAIL");
    }
    await act(async () => {
      controller.run("pure-updates", "A", 1);
      for (let i = 0; i < 100; i++) {
        await new Promise(resolve => setTimeout(resolve, 20));
        if (!Behavon.getSnapshot(controller.view)()?.running) break;
      }
    });
    expect(container.querySelector("[data-overview]")).toBeNull();
    expect(container.querySelectorAll("[data-analysis]")).toHaveLength(21);
    const buttonFor = (selector:string) => container.querySelector<HTMLButtonElement>(selector)!;
    await act(async()=>buttonFor("[data-extended]").click());
    expect(container.querySelectorAll("[data-workload]")).toHaveLength(39);
    const repeat = container.querySelector<HTMLSelectElement>("#repeat")!;
    await act(async()=>{
      repeat.value="5";
      repeat.dispatchEvent(new Event("change",{bubbles:true}));
    });
    // React applies updates when act ends, so each DOM check follows its own short act.
    const waitFor = async (what:string, limitMs:number, done:()=>boolean) => {
      const deadline = performance.now() + limitMs;
      while (!done()) {
        if (performance.now() > deadline) {
          const status = container.querySelector("[role=status]")?.textContent;
          throw new Error(`Timed out after ${limitMs}ms waiting for ${what} (status: ${status})`);
        }
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
      }
    };
    const extendedIdle = () => !buttonFor("[data-extended-all]").disabled;
    await act(async()=>buttonFor('[data-workload="11B"]').click());
    await waitFor("the 11B result and the end of its run", 10000, () =>
      container.querySelector('[data-extended-result="11B"]') !== null && extendedIdle());
    const report = container.querySelector('[data-extended-result="11B"]');
    expect(report?.querySelector("caption")?.textContent).toContain("× 5");
    expect(report?.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(report?.textContent).not.toContain("FAIL");
    expect(buttonFor("[data-export]").disabled).toBe(false);
    await act(async()=>buttonFor('[data-workload="15A"]').click());
    await act(async()=>buttonFor("[data-stop]").click());
    await waitFor("the stopped 15A run to end", 5000, extendedIdle);
    expect(buttonFor("[data-extended-all]").disabled).toBe(false);
    expect(container.querySelector('[data-extended-result="15A"]')).toBeNull();
    await act(async () => root.unmount());
    container.remove();
    controller.dispose();
  }, 30000);
});
