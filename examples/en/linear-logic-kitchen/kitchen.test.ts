import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Kitchen } from "./kitchen";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const pantry = ["flour", "flour", "egg", "milk", "butter", "oven", "pan"];

describe("linear logic kitchen", () => {
  it("uses up ingredients and keeps tools", async () => {
    const kitchen = Behavon.createModel(Kitchen, pantry);
    const view = Behavon.getSnapshot(kitchen.view);
    await settle();
    expect(view()).toEqual({
      pantry: { flour: 2, egg: 1, milk: 1, butter: 1, oven: 1, pan: 1 },
      cooked: undefined,
    });

    kitchen.cook("dough");
    await settle();
    expect(view()).toEqual({
      pantry: { flour: 1, milk: 1, butter: 1, oven: 1, pan: 1, dough: 1 },
      cooked: true,
    });

    kitchen.cook("bread");
    await settle();
    expect(view()).toEqual({
      pantry: { flour: 1, milk: 1, butter: 1, oven: 1, pan: 1, bread: 1 },
      cooked: true,
    });
    kitchen.dispose();
  });

  it("cannot use the one egg for two recipes", async () => {
    const kitchen = Behavon.createModel(Kitchen, pantry);
    const view = Behavon.getSnapshot(kitchen.view);
    kitchen.cook("batter");
    await settle();
    expect(view()?.cooked).toBe(true);

    // The egg went into the batter, so there is none for dough.
    kitchen.cook("dough");
    await settle();
    expect(view()).toEqual({
      pantry: { flour: 1, butter: 1, oven: 1, pan: 1, batter: 1 },
      cooked: false,
    });

    kitchen.cook("pancake");
    await settle();
    expect(view()).toEqual({ pantry: { flour: 1, oven: 1, pan: 1, pancake: 1 }, cooked: true });
    kitchen.dispose();
  });

  it("does not cook a recipe it does not know", async () => {
    const kitchen = Behavon.createModel(Kitchen, pantry);
    const view = Behavon.getSnapshot(kitchen.view);
    kitchen.cook("cake");
    await settle();
    expect(view()?.cooked).toBe(false);
    kitchen.dispose();
  });
});
