import { describe, expect, it } from "vitest";
import { runAllBenchmarks } from "./runner";
import { distribution } from "./statistics";
import { createBehavon } from "./behavon-impl";
import { createZustand } from "./zustand-impl";
import { createRedux } from "./rtk-impl";
import { flushMicrotasks, type Measurement, variants } from "./types";

describe("benchmark contracts", () => {
  it("computes chunk percentiles, dispersion and strict spike thresholds", () => {
    const ms = [...Array<number>(97).fill(1), 5, 6, 20];
    expect(distribution(ms, 100)).toMatchObject({ n:100, p50Us:10, p95Us:10, p99Us:60,
      relative:2, absolute:1, maxUs:200 });
    expect(distribution([1,3], 1000)).toMatchObject({ meanUs:2, sdUs:1, p50Us:2,
      cvPercent:50, p99Us:null, p95Us:null });
    expect(distribution([0], 1)).toMatchObject({ relative:null, cvPercent:null, sdUs:null });
    expect(distribution(ms.slice(1), 1)?.p99Us).toBeNull();
  });

  it("pools equal chunks across nine runs without short tails", async () => {
    const rounds = new Set<number | undefined>();
    const [r] = await runAllBenchmarks({ pureOperations: 7, yieldEvery: 3 },
      p => rounds.add(p.round), "pure-updates", "B", 9);
    expect(rounds.size).toBe(9);
    expect(r.samples).toHaveLength(9);
    for (const m of r.measurements) {
      expect(m.chunkMs).toHaveLength(2);
      expect(r.distributions?.[m.library]).toMatchObject({ n:18, operations:3 });
      const times = r.samples!.map(run => run.find(row => row.library === m.library)!.totalMs);
      expect(m.totalMs).toBe(times.sort((a,b) => a-b)[4]);
    }
  });
  it("validates 18 non-DOM comparisons including repeated cell edits and partial cycles", async () => {
    const progress = new Set<string>();
    const results = await runAllBenchmarks({
      pureOperations: 43, highFreqOperations: 120, isolatedPanels: 12, isolatedOperations: 53,
      fanoutPanels: 40, fanoutOperations: 17, arrayRows: 10, arrayOperations: 41,
      txOperations: 6, yieldEvery: 30,
    }, p => progress.add(p.id + p.library));
    expect(progress.size).toBe(54);
    expect(new Set(results.map(result => result.id)).size).toBe(18);
    for (const result of results) {
      expect(result.measurements.map(m => m.library)).toEqual(["Behavon", "Zustand", "Redux Toolkit"]);
      for (const m of result.measurements) {
        expect(m.valid, result.id + JSON.stringify(m)).toBe(true);
        expect(m.totalMs).toBeGreaterThanOrEqual(0);
        if (result.id === "isolated-concerns/B") expect(m.notifications).toBe(0);
        if (result.id === "subscriber-fanout/A") expect(m.notifications).toBe(85);
        if (result.id === "subscriber-fanout/B") expect(m.checks).toBe(17);
        if (result.id === "subscriber-fanout/C") expect(m.checks).toBe(680);
        if (result.id === "atomic-transaction/C") expect(m.audit).toBe(5);
        if (result.id === "atomic-transaction/A") {
          expect(m.rawConsistent).toBe(m.rawSuccess + m.rawFailure === 0);
          expect(m.accepted).toBe(5);
          expect(m.rejected).toBe(1);
          // Settlement and raw exposure are separate. Never require a library to glitch.
          expect(m.glitches).toBe(0);
          expect(m.checksum).toBe(10001 * 100000 + 9999);
          expect(m.notifications).toBe(10);
        }
      }
    }
  });

  it("withholds the computed value until the single final publication", async () => {
    for (const factory of [createBehavon, createZustand, createRedux]) for (const variant of variants) {
      const driver = factory({ scenario: "pure-updates", variant, size: 1, operations: 3,
        metrics: {} as Measurement });
      for (let i = 1; i <= 3; i++) {
        driver.step(i);
        await flushMicrotasks();
        expect(driver.read()).toBeNaN();
      }
      driver.finish!();
      expect(driver.read()).toBe({ A: 309, B: 309, C: 313 }[variant]);
      driver.dispose?.();
    }
  });

  it("checks every transfer including both directions and insufficient funds", async () => {
    for (const factory of [createBehavon, createZustand, createRedux]) for (const variant of variants) {
      const metrics = { notifications: 0, checks: 0, glitches: 0, accepted: 0, rejected: 0, wrong: 0,
        rawFailure: 0, rawSuccess: 0 } as Measurement;
      const driver = factory({ scenario: "atomic-transaction", size: 2, operations: 6, variant, metrics });
      for (const [i, a] of [9999,10000,9999,10000,10000,10001].entries()) {
        driver.step(i + 1);
        await flushMicrotasks();
        expect(driver.read()).toBe(a * 100000 + 20000 - a);
        expect(metrics.glitches).toBe(0);
        expect(metrics.wrong).toBe(0);
      }
      driver.dispose!();
    }
  });

  it("detects intermediate exposure without counting a refusal as a settled debit", async () => {
    const { coordinated, bankDriver } = await import("./contracts");
    function cell<T>(value: T) {
      const listeners = new Set<() => void>();
      return {
        get: () => value,
        set(next: T) { value = next; listeners.forEach(listener => listener()); },
        subscribe(callback: () => void) { listeners.add(callback); return () => listeners.delete(callback); },
      };
    }
    const metrics = { accepted: 0, rejected: 0, wrong: 0, notifications: 0, checks: 0,
      rawSuccess: 0, rawFailure: 0, glitches: 0 } as Measurement;
    const driver = bankDriver(coordinated([cell(10000), cell(10000)], cell([10000, 10000, 0] as const)), {
      scenario: "atomic-transaction", variant: "A", operations: 5, size: 2, metrics,
    });
    for (let i = 1; i <= 5; i++) driver.step(i);
    expect(metrics).toMatchObject({ accepted: 4, rejected: 1, rawSuccess: 4, rawFailure: 1,
      notifications: 8, glitches: 0, wrong: 0 });
    driver.dispose?.();
  });

  it("rotates execution order without changing the displayed order", async () => {
    const order: string[] = [];
    const results = await runAllBenchmarks({ pureOperations: 3, yieldEvery: 0 },
      p => order.push(p.library), "pure-updates", "A", 3);
    expect(results).toHaveLength(1);
    expect(results[0].samples).toHaveLength(3);
    expect(order.filter((_, i) => i % 3 === 0)).toEqual(["Behavon", "Zustand", "Redux Toolkit"]);
    expect(results[0].measurements.every(m => m.checksum === 309)).toBe(true);
  });
});
