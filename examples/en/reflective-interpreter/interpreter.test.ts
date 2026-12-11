import { describe, expect, it } from "vitest";
import Behavon, { bag, crl, q, rl, term, v } from "behavon";
import {
  InterpreterDemo,
  ZERO,
  buildInterpreterInput,
  decodeInterpreterOutput,
  interpreterRules,
  runInterpreter,
} from "./interpreter";

const settle = () => Promise.resolve();

describe("Reflective Interpreter (en)", () => {
  it("rewrites ground and variable rules with trace and fuel limits", () => {
    const rules = [
      rl("dup", term("pair", v("X"), v("X")), term("same", v("X"))),
      rl("other", term("pair", v("X"), v("Y")), term("diff", v("X"), v("Y"))),
    ];
    const subject = term("wrap", term("pair", "k", "k"), term("pair", "x", "y"));
    expect(runInterpreter(rules, subject, 10)).toMatchObject({
      status: "stuck",
      term: term("wrap", term("same", "k"), term("diff", "x", "y")),
      steps: 2,
      trace: [
        { label: "dup", path: [0] },
        { label: "other", path: [1] },
      ],
    });

    expect(runInterpreter(rules, subject, 1)).toMatchObject({
      status: "limit",
      term: term("wrap", term("same", "k"), term("pair", "x", "y")),
      steps: 1,
    });
  });

  it("distinguishes unsupported, invalid, and driver-limit outcomes", () => {
    expect(runInterpreter([crl("c", "a", "b", () => true)], "a", 5).status).toBe("unsupported");
    expect(runInterpreter([rl("b", bag("a"), bag("b"))], "a", 5).status).toBe("unsupported");
    expect(runInterpreter([rl("q", q("a"), "b")], "a", 5).status).toBe("unsupported");
    expect(runInterpreter([rl("dup", "a", "b"), rl("dup", "b", "c")], "a", 5).status).toBe("invalid");
    expect(runInterpreter([rl("unbound", "a", term("f", v("Z")))], "a", 5)).toMatchObject({
      status: "invalid",
      reason: "unbound-rhs-variable:Z",
    });

    const input = buildInterpreterInput([rl("ab", "a", "b")], "a", 2);
    expect(input.ok).toBe(true);
    expect(interpreterRules).toHaveLength(69);
    const direct = runInterpreter([rl("ab", "a", "b")], "a", 2);
    expect(direct).toMatchObject({ status: "stuck", term: "b", steps: 1 });
    expect(decodeInterpreterOutput(term("done", "stuck", term("atom", "b"), ZERO, term("nil")), 1)).toMatchObject({
      status: "stuck",
      term: "b",
      steps: 0,
    });
  });

  it("publishes run results through InterpreterDemo", async () => {
    const demo = Behavon.createModel(InterpreterDemo, undefined);
    await settle();
    expect(Behavon.getSnapshot(demo.view)()?.run).toBeUndefined();

    demo.run([rl("ab", "a", "b")], "a", 5);
    await settle();
    expect(Behavon.getSnapshot(demo.view)()?.run?.result).toMatchObject({
      status: "stuck",
      term: "b",
      steps: 1,
    });
    demo.dispose();
  });
});
