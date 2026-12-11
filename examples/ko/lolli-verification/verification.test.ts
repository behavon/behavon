import { afterEach, describe, expect, it } from "vitest";
import Behavon, { type TypedModelRef } from "behavon";
import { gAtom } from "../lolli-interpreter/ast";
import { FAMILY_DELTAS, FAMILY_GAMMAS, X, compareWithOracle, formatAnswer } from "../lolli-interpreter/first-order-family";
import { LOLLI_PROPERTIES } from "../lolli-interpreter/properties";
import { DEFAULT_PROPERTY_SEED } from "../lolli-interpreter/property-generators";
import { LolliVerificationDemo, type LolliVerificationPort, type VerificationView } from "./verification";

// Signals change state; the view snapshot is published by an Effect after the update.
const settle = () => Promise.resolve();

let demo: TypedModelRef<LolliVerificationPort> | undefined;
afterEach(() => {
  demo?.dispose();
  demo = undefined;
});

function start() {
  demo = Behavon.createModel(LolliVerificationDemo, undefined);
  const view = async (): Promise<VerificationView> => {
    await settle();
    const current = Behavon.getSnapshot(demo!.view)();
    if (current === undefined) throw new Error("no view");
    return current;
  };
  return { demo, view };
}

describe("LolliVerificationDemo", () => {
  it("starts at the default seed with nothing checked", async () => {
    const { view } = start();
    expect((await view()).seed).toBe(DEFAULT_PROPERTY_SEED);
    expect((await view()).familySize).toBe(1_020);
    expect((await view()).propertyCases).toBe(40);
    expect((await view()).lastQuery).toBeUndefined();
    expect((await view()).properties.map((p) => p.id)).toEqual(LOLLI_PROPERTIES.map((p) => p.id));
    expect((await view()).properties.every((p) => p.result === undefined)).toBe(true);
  });

  it("draws queries from the seed: the same seed draws the same queries", async () => {
    const { demo, view } = start();
    demo.compareNext();
    demo.compareNext();
    const first = (await view()).lastQuery;
    expect((await view()).drawn).toBe(2);
    expect(first?.status).toBe("exhausted");
    expect(first?.agree).toBe(true);
    expect(first?.interpreter).toEqual(first?.oracle);

    demo.setSeed(DEFAULT_PROPERTY_SEED);
    expect((await view()).drawn).toBe(0);
    expect((await view()).lastQuery).toBeUndefined();
    demo.compareNext();
    demo.compareNext();
    expect((await view()).lastQuery?.label).toBe(first?.label);
  });

  it("compares the whole family with the oracle, counting runs and timing each", async () => {
    const { demo, view } = start();
    demo.compareAll();
    const first = (await view()).family;
    expect(first).toMatchObject({ total: 1_020, checked: 1_020, provable: 207, limited: [], mismatches: [], run: 1 });
    expect(first?.elapsedMs).toBeGreaterThan(0);
    // The same result again; only the run count and the time show that it ran again.
    demo.compareAll();
    expect((await view()).family).toMatchObject({ provable: 207, mismatches: [], run: 2 });
  }, 60_000);

  it("checks one property or all of them with the current seed, counting runs and timing each, and a new seed clears them", async () => {
    const { demo, view } = start();
    demo.checkProperty("multiplicity");
    const multiplicity = (await view()).properties.find((p) => p.id === "multiplicity")?.result;
    expect(multiplicity).toEqual({ id: "multiplicity", seed: DEFAULT_PROPERTY_SEED + 2, cases: 40 });
    expect((await view()).properties.find((p) => p.id === "multiplicity")?.runInfo?.run).toBe(1);
    demo.checkProperty("multiplicity");
    const again = (await view()).properties.find((p) => p.id === "multiplicity")?.runInfo;
    expect(again?.run).toBe(2);
    expect(again?.elapsedMs).toBeGreaterThan(0);
    expect((await view()).allProperties).toBeUndefined();
    expect((await view()).properties.filter((p) => p.result !== undefined)).toHaveLength(1);

    demo.setSeed(7);
    expect((await view()).properties.every((p) => p.result === undefined && p.runInfo === undefined)).toBe(true);
    demo.checkAllProperties();
    expect((await view()).allProperties?.run).toBe(1);
    expect((await view()).allProperties?.elapsedMs).toBeGreaterThan(0);
    // Each property counts its own checks, from its button or from "check all".
    expect((await view()).properties.every((p) => p.runInfo?.run === 1)).toBe(true);
    for (const { id, result } of (await view()).properties) {
      expect(result?.failure, id).toBeUndefined();
      expect(result?.cases, id).toBe(40);
    }
    expect((await view()).properties.find((p) => p.id === "exchange")?.result?.seed).toBe(8);
  }, 60_000);

  it("ignores a seed that is not an integer", async () => {
    const { demo, view } = start();
    demo.setSeed(Number.NaN);
    expect((await view()).seed).toBe(DEFAULT_PROPERTY_SEED);
  });

  // The examples of the context explanation on screen and in the README: the same goal p(X) in four contexts.
  it("gives the answers the context explanation states", () => {
    const answers = (gi: number, di: number) => {
      const result = compareWithOracle(gAtom("p", X), FAMILY_GAMMAS[gi], FAMILY_DELTAS[di]);
      expect(result.agree, `Γ#${gi} Δ#${di}`).toBe(true);
      return result.interpreter.map(formatAnswer);
    };
    expect(answers(2, 0)).toEqual(["X = a, Y = _0", "X = b, Y = _0"]);
    expect(answers(0, 3)).toEqual([]);
    expect(answers(2, 3)).toEqual([]);
    expect(answers(0, 1)).toEqual(["X = a, Y = _0"]);
  });

  it("ignores a seed that would leave the safe integers once a property offset is added", async () => {
    const { demo, view } = start();
    demo.setSeed(7);
    demo.setSeed(2 ** 53);
    expect((await view()).seed).toBe(7);
    demo.setSeed(1e21);
    expect((await view()).seed).toBe(7);
  });
});
