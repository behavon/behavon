import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Family } from "./family";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("forward chaining", () => {
  it("derives every ancestor from the parent facts", async () => {
    const family = Behavon.createModel(Family, [["tom", "bob"], ["bob", "ann"]]);
    const view = Behavon.getSnapshot(family.view);
    await settle();
    expect(view()?.facts).toEqual(["parent(bob, ann)", "parent(tom, bob)"]);

    family.infer();
    await settle();
    expect(view()?.facts).toEqual([
      "ancestor(bob, ann)",
      "ancestor(tom, ann)",
      "ancestor(tom, bob)",
      "parent(bob, ann)",
      "parent(tom, bob)",
    ]);
    family.dispose();
  });

  it("adds nothing when everything is already derived", async () => {
    const family = Behavon.createModel(Family, [["tom", "bob"], ["bob", "ann"]]);
    const view = Behavon.getSnapshot(family.view);
    family.infer();
    await settle();
    const first = view()?.facts;
    family.infer();
    await settle();
    expect(view()?.facts).toEqual(first);
    family.dispose();
  });

  it("derives more when a fact is added later", async () => {
    const family = Behavon.createModel(Family, [["tom", "bob"], ["bob", "ann"]]);
    const view = Behavon.getSnapshot(family.view);
    family.infer();
    family.addParent("ann", "joe");
    family.infer();
    await settle();
    expect(view()?.facts.filter((fact) => fact.startsWith("ancestor"))).toEqual([
      "ancestor(ann, joe)",
      "ancestor(bob, ann)",
      "ancestor(bob, joe)",
      "ancestor(tom, ann)",
      "ancestor(tom, bob)",
      "ancestor(tom, joe)",
    ]);
    family.dispose();
  });
});
