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

describe("Rewriting Strategy DSL", () => {
  it("executes seq in order and short-circuits on failure", () => {
    const ok = runStrategy(chainRules, "a", sSeq(sApply("ab"), sApply("bc")));
    expect(ok).toEqual({ status: "success", term: "c", appliedCount: 2 });

    const fail = runStrategy(chainRules, "a", sSeq(sApply("bc"), sApply("ab")));
    expect(fail).toEqual({ status: "failure", term: "a", appliedCount: 0 });
  });

  it("branches with orElse while preserving partial effects of a failed left branch", () => {
    // Left branch applies ab (a -> b) then fails on cd; orElse runs bc on b -> c.
    const res = runStrategy(
      chainRules,
      "a",
      sOrElse(sSeq(sApply("ab"), sApply("cd")), sApply("bc")),
    );
    expect(res).toEqual({ status: "success", term: "c", appliedCount: 2 });

    // When left succeeds, right is not executed.
    const leftOk = runStrategy(chainRules, "a", sOrElse(sApply("ab"), sApply("bc")));
    expect(leftOk).toEqual({ status: "success", term: "b", appliedCount: 1 });
  });

  it("handles try and repeat termination contracts", () => {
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

  it("enforces fuel budgets for repeat(skip), limit(0, A), and nested limits", () => {
    // repeat(skip) exhausts top-level fuel instead of looping forever.
    const repSkip = runStrategy(chainRules, "a", sRepeat(sSkip()), { topFuel: 6 });
    expect(repSkip).toEqual({ status: "exhausted", term: "a", appliedCount: 0 });

    // limit(0, A) never executes A.
    const limZero = runStrategy(chainRules, "a", sLimit(0, sApply("ab")), { topFuel: 10 });
    expect(limZero).toEqual({ status: "exhausted", term: "a", appliedCount: 0 });

    // Exhausted is NOT caught by orElse or try.
    const notCaught = runStrategy(
      chainRules,
      "a",
      sOrElse(sLimit(0, sApply("ab")), sApply("ab")),
      { topFuel: 10 },
    );
    expect(notCaught).toEqual({ status: "exhausted", term: "a", appliedCount: 0 });

    // Nested limits decrement both inner and outer budgets together.
    const nested = runStrategy(
      chainRules,
      "a",
      sLimit(2, sLimit(10, sSeq(sApply("ab"), sApply("bc")))),
      { topFuel: 20 },
    );
    expect(nested.status).toBe("exhausted");
  });

  it("reports target machine exceptions as error without absorbing into orElse/try", () => {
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

  it("produces different execution paths on the same machine with different strategy terms", () => {
    const diamond = [
      rl("left", "start", "L"),
      rl("right", "start", "R"),
    ];
    expect(runStrategy(diamond, "start", sApply("left"))).toEqual({
      status: "success",
      term: "L",
      appliedCount: 1,
    });
    expect(runStrategy(diamond, "start", sApply("right"))).toEqual({
      status: "success",
      term: "R",
      appliedCount: 1,
    });
  });

  it("optimizes strategy terms via rewriting rules and preserves observable results", () => {
    const raw = sSeq(sSkip(), sSeq(sApply("ab"), sSeq(sTry(sSkip()), sApply("bc"))));
    const opt = optimizeStrategy(raw);
    expect(opt).toEqual(term("seq", term("apply", "ab"), term("apply", "bc")));

    const before = runStrategy(chainRules, "a", raw, { topFuel: 50 });
    const after = runStrategy(chainRules, "a", opt, { topFuel: 50 });
    expect(before).toEqual(after);
  });

  it("optimizes seq(S, skip) to S and preserves success and failure", () => {
    const raw = sSeq(sSeq(sApply("ab"), sSkip()), sSeq(sApply("bc"), sSkip()));
    const opt = optimizeStrategy(raw);
    expect(opt).toEqual(sSeq(sApply("ab"), sApply("bc")));
    const before = runStrategy(chainRules, "a", raw, { topFuel: 50 });
    expect(before).toEqual({ status: "success", term: "c", appliedCount: 2 });
    expect(runStrategy(chainRules, "a", opt, { topFuel: 50 })).toEqual(before);

    // The left part fails, so the trailing skip never runs either way.
    const failing = sSeq(sApply("cd"), sSkip());
    expect(optimizeStrategy(failing)).toEqual(sApply("cd"));
    const failedBefore = runStrategy(chainRules, "a", failing, { topFuel: 50 });
    expect(failedBefore.status).toBe("failure");
    expect(runStrategy(chainRules, "a", sApply("cd"), { topFuel: 50 })).toEqual(failedBefore);
  });

  it("does not optimize inside a limit body, where every entry is charged to the local budget", () => {
    const abRules = [rl("ab", "a", "b")];
    const raw = sLimit(1, sSeq(sSkip(), sApply("ab")));
    const opt = optimizeStrategy(raw);
    expect(opt).toEqual(raw);
    expect(runStrategy(abRules, "a", raw)).toEqual({ status: "exhausted", term: "a", appliedCount: 0 });
    expect(runStrategy(abRules, "a", opt)).toEqual(runStrategy(abRules, "a", raw));
    // Removing skip also removes the seq entry, so apply fits in the budget.
    expect(runStrategy(abRules, "a", sLimit(1, sApply("ab")))).toEqual({
      status: "success", term: "b", appliedCount: 1,
    });
  });

  it("optimizes outside limits and leaves nested limit bodies as written", () => {
    const inner = sLimit(3, sSeq(sTry(sSkip()), sApply("bc")));
    const raw = sSeq(sSkip(), sSeq(sApply("ab"), sLimit(4, sSeq(sSkip(), inner))));
    const opt = optimizeStrategy(raw);
    expect(opt).toEqual(sSeq(sApply("ab"), sLimit(4, sSeq(sSkip(), inner))));
    // The outer budget of 4 runs out on entering try: seq, skip, limit, seq, try.
    expect(runStrategy(chainRules, "a", raw)).toEqual({ status: "exhausted", term: "b", appliedCount: 1 });
    expect(runStrategy(chainRules, "a", opt)).toEqual(runStrategy(chainRules, "a", raw));
  });
});
