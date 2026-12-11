// V4: what the workload needs from a scheduler, completion waiting and save helpers,
// built from the public API, plain functions and user Hooks only.
import { setImmediate as nextTurn } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { digest } from "./checks";
import { createR0 } from "./r0";
import { createR1, restoreR1, type R1Options } from "./r1";
import { applyDelta, restoreFull } from "./save";
import { smallParams } from "./scales";
import {
  DAY, SYS, SYS_COMBAT, SYS_FORM, SYS_MOVE, SYS_OCCUPY, SYS_ORDERS, SYS_PRODUCE, SYS_REINFORCE, type Params,
} from "./world";

const hourly = [SYS_MOVE, SYS_COMBAT, SYS_OCCUPY];
const daily = [...hourly, SYS_ORDERS, SYS_PRODUCE, SYS_REINFORCE, SYS_FORM];

describe("V4 with the public API", () => {
  it("runs every-Tick and every-24-Tick Systems in the registered order", async () => {
    const r1 = createR1(smallParams);
    try {
      expect([...r1.read().stores[SYS]]).toEqual(daily.flatMap((id) => [id, hourly.includes(id) ? 1 : DAY]));
      for (let t = 1; t <= DAY * 2; t += 1) {
        const ran: number[] = [];
        await r1.tick({ beforeSystem: (id) => { ran.push(id); } });
        expect(ran).toEqual(t % DAY === 0 ? daily : hourly);
      }
    } finally {
      r1.dispose();
    }
  });

  it("confirms each Tick before the next one: no Tick is merged away", async () => {
    const r1 = createR1(smallParams);
    try {
      // A second Tick sent before the first is confirmed is refused instead of being merged.
      const first = r1.tick();
      await expect(r1.tick()).rejects.toThrow("Tick 1 is still in progress");
      expect((await first)?.tick).toBe(1);
      // Sending without any pause between Ticks: one publication per Tick, in order.
      for (let t = 2; t <= 200; t += 1) {
        expect((await r1.tick())?.tick).toBe(t);
        expect(r1.published).toBe(t);
      }
    } finally {
      r1.dispose();
    }
  });

  it.each(["array", "row"] as const)("%s: dispose rejects a Tick that is still waiting", async (strategy) => {
    const r1 = createR1(smallParams, { strategy });
    const waiting = r1.tick();
    r1.dispose();
    r1.dispose();
    await expect(waiting).rejects.toThrow("The world was disposed during tick 1");
    await expect(r1.tick()).rejects.toThrow("The world is disposed");
  });

  it("does not advance while paused and continues after resume", async () => {
    const r0 = createR0(smallParams);
    const r1 = createR1(smallParams);
    try {
      for (let t = 0; t < 30; t += 1) {
        r0.tick();
        await r1.tick();
      }
      const before = digest(r1.read().stores, r1.read().stockRow);
      const published = r1.published;
      r1.pause();
      for (let i = 0; i < 5; i += 1) expect(await r1.tick()).toBeUndefined();
      await nextTurn();
      expect(r1.published).toBe(published);
      expect(digest(r1.read().stores, r1.read().stockRow)).toBe(before);
      r1.resume();
      for (let t = 0; t < 30; t += 1) {
        r0.tick();
        const frame = (await r1.tick())!;
        expect(digest(frame.stores, frame.stockRow)).toBe(digest(r0.stores, r0.stockRow));
      }
    } finally {
      r1.dispose();
    }
  });

  it("restores System order, random state, generations and every store from a full save", async () => {
    const r0 = createR0(smallParams);
    for (let t = 0; t < DAY * 33 + 5; t += 1) r0.tick();
    // A save written by the baseline is read by the Behavon world, and continues the same way.
    const r1 = restoreR1(r0.save());
    try {
      expect(digest(r1.read().stores, r1.read().stockRow)).toBe(digest(r0.stores, r0.stockRow));
      for (let t = 0; t < DAY * 5; t += 1) {
        r0.tick();
        const frame = (await r1.tick())!;
        expect(digest(frame.stores, frame.stockRow)).toBe(digest(r0.stores, r0.stockRow));
      }
    } finally {
      r1.dispose();
    }
  });

  const journaled: readonly (readonly [string, R1Options, Params])[] = [
    ["array columns", { strategy: "array" }, smallParams],
    ["array columns, index writes", { strategy: "array", flush: "index" }, smallParams],
    ["equipment boxes", { strategy: "array", held: "boxes" }, smallParams],
    ["label states with the handler's own record", { strategy: "label" }, smallParams],
    ["array columns at 5% activity", { strategy: "array" }, { ...smallParams, activeTwentieths: 1 }],
  ];
  it.each(journaled)("incremental save, %s: a full save plus the daily deltas gives the current state", async (_name, options, params) => {
    const r1 = createR1(params, { ...options, journal: true });
    try {
      const restored = restoreFull(r1.save());
      let deltaBytes = 0;
      let fullBytes = 0;
      for (let day = 1; day <= 40; day += 1) {
        for (let t = 0; t < DAY; t += 1) await r1.tick();
        const delta = r1.saveDelta();
        deltaBytes += delta.length;
        fullBytes += r1.save().length;
        applyDelta(restored, delta);
        const frame = r1.read();
        if (digest(restored.stores, restored.stockRow) !== digest(frame.stores, frame.stockRow)) {
          throw new Error(`Day ${day}: the save plus deltas differs from the current state`);
        }
      }
      console.log("ECS_VERIFY_V4_DELTA", JSON.stringify({ options, activeTwentieths: params.activeTwentieths, deltaBytes, fullBytes }));
      if (params.activeTwentieths === 1) expect(deltaBytes).toBeLessThan(fullBytes);
    } finally {
      r1.dispose();
    }
  });
});
