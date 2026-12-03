import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Lambda, app, lam, ref } from "./lambda";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const identity = lam("x", ref("x"));
const constant = lam("x", lam("y", ref("x")));

describe("lambda calculus", () => {
  it("reduces an application until nothing is left to reduce", async () => {
    // constant takes two arguments and returns the first.
    const lambda = Behavon.createModel(Lambda, app(app(constant, identity), ref("z")));
    const view = Behavon.getSnapshot(lambda.view);
    await settle();
    expect(view()).toEqual({ term: "((\\x.\\y.x \\x.x) z)", status: "ready", steps: 0 });

    lambda.reduce(1);
    await settle();
    expect(view()).toEqual({ term: "(\\y.x[x:=\\x.x] z)", status: "limit", steps: 1 });

    lambda.reduce(50);
    await settle();
    expect(view()?.term).toBe("\\x.x");
    expect(view()?.status).toBe("stuck");
    lambda.dispose();
  });

  it("keeps an inner parameter with the same name", async () => {
    // The inner \x hides the outer x, so the argument is not put inside it.
    const lambda = Behavon.createModel(Lambda, app(lam("x", lam("x", ref("x"))), ref("a")));
    const view = Behavon.getSnapshot(lambda.view);
    lambda.reduce(50);
    await settle();
    expect(view()?.term).toBe("\\x.x");
    lambda.dispose();
  });

  it("stops at the limit for a term that never finishes", async () => {
    const omega = lam("x", app(ref("x"), ref("x")));
    const lambda = Behavon.createModel(Lambda, app(omega, omega));
    const view = Behavon.getSnapshot(lambda.view);
    lambda.reduce(30);
    await settle();
    expect(view()?.status).toBe("limit");
    expect(view()?.steps).toBe(30);
    lambda.dispose();
  });
});
