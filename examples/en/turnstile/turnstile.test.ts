import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Turnstile } from "./turnstile";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("turnstile", () => {
  it("unlocks with a coin and locks again after one person passes", async () => {
    const turnstile = Behavon.createModel(Turnstile, undefined);
    const view = Behavon.getSnapshot(turnstile.view);
    await settle();
    expect(view()).toEqual({ locked: true, passed: 0, refunds: 0, last: undefined, inputs: 0 });

    turnstile.coin();
    await settle();
    expect(view()).toEqual({ locked: false, passed: 0, refunds: 0, last: "unlock", inputs: 1 });

    turnstile.push();
    await settle();
    expect(view()).toEqual({ locked: true, passed: 1, refunds: 0, last: "pass", inputs: 2 });
    turnstile.dispose();
  });

  it("ignores a push while locked and gives back a coin while unlocked", async () => {
    const turnstile = Behavon.createModel(Turnstile, undefined);
    const view = Behavon.getSnapshot(turnstile.view);
    turnstile.push();
    turnstile.push();
    await settle();
    expect(view()).toEqual({ locked: true, passed: 0, refunds: 0, last: "blocked", inputs: 2 });

    turnstile.coin();
    turnstile.coin();
    turnstile.coin();
    await settle();
    expect(view()).toEqual({ locked: false, passed: 0, refunds: 2, last: "extra-coin", inputs: 5 });

    turnstile.push();
    turnstile.push();
    await settle();
    expect(view()).toEqual({ locked: true, passed: 1, refunds: 2, last: "blocked", inputs: 7 });
    turnstile.dispose();
  });
});
