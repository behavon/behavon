import { afterEach, describe, expect, it } from "vitest";
import Behavon, { type TypedModelRef } from "behavon";
import { LOLLI_PROPERTIES } from "../../ko/lolli-interpreter/properties";
import { DEFAULT_PROPERTY_SEED } from "../../ko/lolli-interpreter/property-generators";
import { LolliVerificationDemo, type LolliVerificationPort, type VerificationView } from "./verification";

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

describe("LolliVerificationDemo (en)", () => {
  it("starts at default seed, draws deterministic queries, and checks properties", async () => {
    const { demo, view } = start();
    expect((await view()).seed).toBe(DEFAULT_PROPERTY_SEED);
    expect((await view()).familySize).toBe(1_020);
    expect((await view()).propertyCases).toBe(40);
    expect((await view()).properties.map((p) => p.id)).toEqual(LOLLI_PROPERTIES.map((p) => p.id));

    demo.compareNext();
    const first = (await view()).lastQuery;
    expect((await view()).drawn).toBe(1);
    expect(first?.agree).toBe(true);

    demo.checkProperty("multiplicity");
    expect((await view()).properties.find((p) => p.id === "multiplicity")?.result).toEqual({
      id: "multiplicity",
      seed: DEFAULT_PROPERTY_SEED + 2,
      cases: 40,
    });

    demo.setSeed(DEFAULT_PROPERTY_SEED);
    expect((await view()).drawn).toBe(0);
    expect((await view()).properties.every((p) => p.result === undefined)).toBe(true);
    demo.compareNext();
    expect((await view()).lastQuery?.label).toBe(first?.label);

    demo.setSeed(Number.NaN);
    expect((await view()).seed).toBe(DEFAULT_PROPERTY_SEED);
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
