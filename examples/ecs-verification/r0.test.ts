import { describe, expect, it } from "vitest";
import { digest, violations } from "./checks";
import { createR0, restoreR0 } from "./r0";
import { smallParams } from "./scales";
import { D_ALIVE, D_GEN, META, M_CDEATHS, M_CREVIVALS, M_DESTROYED, M_FLIPS, M_SPAWNED, refOf, resolve } from "./world";
import * as W from "./world";

describe("R0 baseline", () => {
  it.each([1, 10, 20])("keeps every correctness condition on each Tick at %i/20 activity", (activeTwentieths) => {
    const r0 = createR0({ ...smallParams, activeTwentieths });
    expect(violations(r0.world.params, r0.world.map, r0.stores, r0.stockRow)).toEqual([]);
    for (let t = 0; t < 24 * 45; t += 1) {
      r0.tick();
      const found = violations(r0.world.params, r0.world.map, r0.stores, r0.stockRow);
      if (found.length > 0) throw new Error(`Tick ${t + 1}: ${found.join("; ")}`);
    }
    const meta = r0.stores[META];
    // The run must exercise creation, destruction, occupation, and country death and return.
    expect(meta[M_FLIPS]).toBeGreaterThan(0);
    if (activeTwentieths === 20) {
      expect(meta[M_DESTROYED]).toBeGreaterThan(0);
      expect(meta[M_SPAWNED]).toBeGreaterThan(smallParams.divisions);
      expect(meta[M_CDEATHS]).toBeGreaterThan(0);
      expect(meta[M_CREVIVALS]).toBeGreaterThan(0);
    }
  });

  it("gives the same state on every Tick for the same seed", () => {
    const a = createR0(smallParams);
    const b = createR0(smallParams);
    const other = createR0({ ...smallParams, seed: smallParams.seed + 1 });
    let differs = false;
    for (let t = 0; t < 24 * 12; t += 1) {
      a.tick();
      b.tick();
      other.tick();
      expect(digest(a.stores, a.stockRow)).toBe(digest(b.stores, b.stockRow));
      differs ||= digest(a.stores, a.stockRow) !== digest(other.stores, other.stockRow);
    }
    expect(differs).toBe(true);
  });

  it("continues from a restored save with the same state on every later Tick", () => {
    const original = createR0(smallParams);
    for (let t = 0; t < 24 * 35 + 7; t += 1) original.tick();
    const restored = restoreR0(original.save());
    expect(digest(restored.stores, restored.stockRow)).toBe(digest(original.stores, original.stockRow));
    for (let t = 0; t < 24 * 8; t += 1) {
      original.tick();
      restored.tick();
      expect(digest(restored.stores, restored.stockRow)).toBe(digest(original.stores, original.stockRow));
    }
  });

  it("rejects references to destroyed divisions, also after the slot is reused", () => {
    const r0 = createR0(smallParams);
    const refs = Array.from({ length: smallParams.divisions }, (_, slot) => refOf(r0.stores, slot));
    expect(refs.every((ref) => ref !== undefined)).toBe(true);
    let reused = 0;
    for (let t = 0; t < 24 * 30; t += 1) r0.tick();
    for (const ref of refs) {
      if (ref === undefined) continue;
      const alive = r0.stores[D_ALIVE][ref.slot] === 1;
      const sameGeneration = r0.stores[D_GEN][ref.slot] === ref.generation;
      expect(resolve(r0.stores, ref)).toBe(alive && sameGeneration ? ref.slot : undefined);
      if (alive && !sameGeneration) reused += 1;
    }
    expect(reused).toBeGreaterThan(0);
    expect(resolve(r0.stores, { slot: -1, generation: 0 })).toBeUndefined();
    expect(resolve(r0.stores, { slot: smallParams.divisions, generation: 0 })).toBeUndefined();
  });

  it("hands a capitulating country to the province's owner when its annexer fell earlier in the same Tick", () => {
    const p = { provinces: 12, sea: 0, states: 3, countries: 3, equipment: 1, battalions: 1, support: 0, divisions: 3, activeTwentieths: 20, seed: 1 };
    const w = W.createWorld(p);
    const s = w.s;
    const B = 0, A = 1, C = 2;
    const owner = [B, B, C, C, A, A, C, C, C, C, C, C];
    s[W.C_PHEAD].fill(-1);
    s[W.C_PROVCOUNT].fill(0);
    owner.forEach((c, q) => {
      const head = s[W.C_PHEAD][c];
      s[W.P_OPREV][q] = -1;
      s[W.P_ONEXT][q] = head;
      if (head >= 0) s[W.P_OPREV][head] = q;
      s[W.C_PHEAD][c] = q;
      s[W.P_OWNER][q] = c;
      s[W.C_PROVCOUNT][c] += 1;
    });
    // C takes both of A's provinces, A takes one of B's: A falls first, then B's annexer A is already dead.
    const place: [number, number][] = [[C, 4], [C, 5], [A, 0]];
    s[W.P_GHEAD].fill(-1);
    s[W.C_DIVCOUNT].fill(0);
    place.forEach(([c, q], d) => {
      s[W.D_COUNTRY][d] = c;
      s[W.D_PROV][d] = q;
      s[W.D_GPREV][d] = -1;
      s[W.D_GNEXT][d] = -1;
      s[W.P_GHEAD][q] = d;
      s[W.C_DIVCOUNT][c] += 1;
    });
    W.tick(w);
    expect([...s[W.C_ALIVE]]).toEqual([0, 0, 1]);
    expect([...s[W.C_PROVCOUNT]]).toEqual([0, 0, 12]);
    expect(violations(p, w.map, s, w.stockRow)).toEqual([]);
  });
});
