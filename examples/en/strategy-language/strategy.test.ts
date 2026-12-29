import { describe, expect, it } from "vitest";
import { crl, rl, term } from "behavon";
import {
  optimizeStrategy,
  runStrategy,
  sApply,
  sLimit,
  sOrElse,
  sRepeat,
  sSeq,
  sSkip,
  sStep,
  sTry,
} from "./strategy";

const chainRules = [
  rl("ab", "a", "b"),
  rl("bc", "b", "c"),
  rl("cd", "c", "d"),
];

describe("Rewriting Strategy DSL (en)", () => {
  it("executes seq, orElse, try, and repeat with expected contracts", () => {
    expect(runStrategy(chainRules, "a", sSeq(sApply("ab"), sApply("bc")))).toEqual({
      status: "success",
      term: "c",
      appliedCount: 2,
    });
    expect(runStrategy(chainRules, "a", sSeq(sApply("bc"), sApply("ab")))).toEqual({
      status: "failure",
      term: "a",
      appliedCount: 0,
    });
    expect(
      runStrategy(chainRules, "a", sOrElse(sSeq(sApply("ab"), sApply("cd")), sApply("bc"))),
    ).toEqual({ status: "success", term: "c", appliedCount: 2 });
    expect(runStrategy(chainRules, "a", sTry(sApply("cd")))).toEqual({
      status: "success",
      term: "a",
      appliedCount: 0,
    });
    expect(runStrategy(chainRules, "a", sRepeat(sStep()))).toEqual({
      status: "success",
      term: "d",
      appliedCount: 3,
    });
  });

  it("enforces fuel budgets and reports target machine exceptions without absorbing into orElse/try", () => {
    expect(runStrategy(chainRules, "a", sRepeat(sSkip()), { topFuel: 6 })).toEqual({
      status: "exhausted",
      term: "a",
      appliedCount: 0,
    });
    expect(runStrategy(chainRules, "a", sLimit(0, sApply("ab")), { topFuel: 10 })).toEqual({
      status: "exhausted",
      term: "a",
      appliedCount: 0,
    });
    expect(runStrategy(chainRules, "a", sOrElse(sLimit(0, sApply("ab")), sApply("ab")), { topFuel: 10 })).toEqual({
      status: "exhausted",
      term: "a",
      appliedCount: 0,
    });

    const boom = new Error("target-boom");
    const throwingRules = [
      crl("explode", "a", "b", () => {
        throw boom;
      }),
      rl("fallback", "a", "c"),
    ];
    expect(runStrategy(throwingRules, "a", sTry(sApply("explode")))).toEqual({
      status: "error",
      term: "a",
      error: boom,
    });
    expect(runStrategy(throwingRules, "a", sOrElse(sApply("explode"), sApply("fallback")))).toEqual({
      status: "error",
      term: "a",
      error: boom,
    });
  });

  it("optimizes strategy terms outside limit bodies while preserving observable results", () => {
    const raw = sSeq(sSkip(), sSeq(sApply("ab"), sSeq(sTry(sSkip()), sApply("bc"))));
    const opt = optimizeStrategy(raw);
    expect(opt).toEqual(term("seq", term("apply", "ab"), term("apply", "bc")));
    expect(runStrategy(chainRules, "a", opt, { topFuel: 50 })).toEqual(
      runStrategy(chainRules, "a", raw, { topFuel: 50 }),
    );

    const limited = sLimit(1, sSeq(sSkip(), sApply("ab")));
    expect(optimizeStrategy(limited)).toEqual(limited);
    // Removing skip also removes the seq entry, so apply fits in the budget.
    expect(runStrategy([rl("ab", "a", "b")], "a", sLimit(1, sApply("ab")))).toEqual({
      status: "success", term: "b", appliedCount: 1,
    });
    expect(runStrategy([rl("ab", "a", "b")], "a", limited)).toEqual({
      status: "exhausted",
      term: "a",
      appliedCount: 0,
    });
  });
});
