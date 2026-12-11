import { describe, expect, it } from "vitest";
import Behavon, { bag, crl, q, rl, term, v, type Model, type RuleTerm, type Term } from "behavon";
import {
  buildInterpreterInput,
  decodeInterpreterOutput,
  interpreterRules,
  runInterpreter,
  type StepTrace,
} from "./interpreter";

interface NativeRunResult {
  readonly status: "stuck" | "limit";
  readonly term: Term;
  readonly steps: number;
  readonly trace: readonly StepTrace[];
}

interface NativeRunnerInput {
  readonly rules: readonly RuleTerm[];
  readonly subject: Term;
  readonly fuel: number;
  readonly onResult: (res: NativeRunResult) => void;
}

const NativeOracleMachine = Behavon.createMachine<Term>({
  name: "native-oracle",
  initial: (input) => input,
  rules: [],
});

const NativeRunner: Model<NativeRunnerInput, undefined> = (input) => {
  const [, machine] = Behavon.useMachine(NativeOracleMachine, input.subject, {
    notify: "manual",
    trace: { limit: 1000 },
  });
  Behavon.useEffect(() => {
    for (const rule of input.rules) machine.addRule(rule);
    const res = machine.rewrite(input.fuel);
    const trace: StepTrace[] = [];
    for (const entry of machine.trace.read()) {
      if (entry.kind === "transition") {
        trace.push({ label: entry.ruleLabel, path: entry.path });
      }
    }
    input.onResult({ status: res.status, term: res.term, steps: res.steps, trace });
  }, [machine, input]);
  return undefined;
};

function runNative(rules: readonly RuleTerm[], subject: Term, fuel: number): NativeRunResult {
  let result: NativeRunResult = { status: "stuck", term: subject, steps: 0, trace: [] };
  const instance = Behavon.createModel(NativeRunner, {
    rules,
    subject,
    fuel,
    onResult: (res) => {
      result = res;
    },
  });
  instance.dispose();
  return result;
}

const peanoRules: readonly RuleTerm[] = [
  rl("add-z", term("add", term("z"), v("Y")), v("Y")),
  rl("add-s", term("add", term("s", v("X")), v("Y")), term("s", term("add", v("X"), v("Y")))),
  rl("mul-z", term("mul", term("z"), v("Y")), term("z")),
  rl("mul-s", term("mul", term("s", v("X")), v("Y")), term("add", v("Y"), term("mul", v("X"), v("Y")))),
];

const boolRules: readonly RuleTerm[] = [
  rl("not-t", term("not", true), false),
  rl("not-f", term("not", false), true),
  rl("and-t", term("and", true, v("X")), v("X")),
  rl("and-f", term("and", false, v("X")), false),
  rl("or-t", term("or", true, v("X")), true),
  rl("or-f", term("or", false, v("X")), v("X")),
];

function peano(n: number): Term {
  let acc: Term = term("z");
  for (let i = 0; i < n; i += 1) acc = term("s", acc);
  return acc;
}

describe("Reflective Interpreter (Level 1 + Differential Testing)", () => {
  it("handles ground rewriting, stuck, fuel=0, and cyclic limit exactly like native", () => {
    const rules = [rl("ab", "a", "b")];
    const r1 = runInterpreter(rules, "a", 5);
    expect(r1).toMatchObject({ status: "stuck", term: "b", steps: 1, trace: [{ label: "ab", path: [] }] });

    const rStuck = runInterpreter(rules, "c", 5);
    expect(rStuck).toMatchObject({ status: "stuck", term: "c", steps: 0, trace: [] });

    // Fuel 0 returns limit without checking normal form.
    const rZero = runInterpreter(rules, "c", 0);
    expect(rZero).toMatchObject({ status: "limit", term: "c", steps: 0, trace: [] });
    expect(runNative(rules, "c", 0)).toMatchObject({ status: "limit", term: "c", steps: 0 });

    // Exact last step reaching normal form still returns limit (matching native).
    const rExact = runInterpreter(rules, "a", 1);
    expect(rExact).toMatchObject({ status: "limit", term: "b", steps: 1 });
    expect(runNative(rules, "a", 1)).toMatchObject({ status: "limit", term: "b", steps: 1 });

    // Identity rule counts as a step.
    const idRules = [rl("id", "a", "a")];
    expect(runInterpreter(idRules, "a", 3)).toMatchObject({ status: "limit", term: "a", steps: 3 });
    expect(runNative(idRules, "a", 3)).toMatchObject({ status: "limit", term: "a", steps: 3 });
  });

  it("matches variables, repeated variables, different arities, and subterm positions", () => {
    const rules = [
      rl("dup", term("pair", v("X"), v("X")), term("same", v("X"))),
      rl("other", term("pair", v("X"), v("Y")), term("diff", v("X"), v("Y"))),
    ];
    expect(runInterpreter(rules, term("pair", 1, 1), 5)).toMatchObject({
      status: "stuck",
      term: term("same", 1),
      steps: 1,
    });
    expect(runInterpreter(rules, term("pair", 1, 2), 5)).toMatchObject({
      status: "stuck",
      term: term("diff", 1, 2),
      steps: 1,
    });
    // Arity mismatch does not match pair/2.
    expect(runInterpreter(rules, term("pair", 1), 5)).toMatchObject({
      status: "stuck",
      term: term("pair", 1),
      steps: 0,
    });
    // Subterm rewriting + root-first priority.
    const nested = term("wrap", term("pair", "k", "k"), term("pair", "x", "y"));
    const interpreted = runInterpreter(rules, nested, 10);
    const native = runNative(rules, nested, 10);
    expect(interpreted).toMatchObject({
      status: native.status,
      term: native.term,
      steps: native.steps,
      trace: native.trace,
    });
  });

  it("keeps encoded names apart: interpreter names, atoms named like variables, and bindings across rules", () => {
    const expectSameAsNative = (rules: readonly RuleTerm[], subject: Term, fuel: number) => {
      const interpreted = runInterpreter(rules, subject, fuel);
      const native = runNative(rules, subject, fuel);
      expect(interpreted).toMatchObject({
        status: native.status,
        term: native.term,
        steps: native.steps,
        trace: native.trace,
      });
      return native;
    };

    // Object variables named like the interpreter's own variables, and ops/atoms named like its encoding.
    const shadowRules = [
      rl(
        "shadow",
        term("interp", v("K"), term("cons", v("Env"), "nil")),
        term("variable", v("Env"), term("atom", v("K")), "compound"),
      ),
    ];
    expect(expectSameAsNative(shadowRules, term("interp", 1, term("cons", 2, "nil")), 5)).toMatchObject({
      status: "stuck",
      term: term("variable", 2, term("atom", 1), "compound"),
      steps: 1,
    });

    // A variable and an atom with the same name in one rule: only the atom "x" matches the atom position.
    const sameNameRules = [rl("swap", term("pair", v("x"), "x"), term("pair", "x", v("x")))];
    expect(expectSameAsNative(sameNameRules, term("pair", 1, "x"), 5)).toMatchObject({
      status: "stuck",
      term: term("pair", "x", 1),
      steps: 1,
    });
    expect(expectSameAsNative(sameNameRules, term("pair", 1, 2), 5)).toMatchObject({ status: "stuck", steps: 0 });

    // The first rule binds X = 1 and then fails; the second rule's X must start unbound (X = 2).
    const reuseRules = [
      rl("first", term("g", v("X"), "no"), "bad"),
      rl("second", term("g", v("Y"), v("X")), term("res", v("X"))),
    ];
    expect(expectSameAsNative(reuseRules, term("g", 1, 2), 5)).toMatchObject({
      status: "stuck",
      term: term("res", 2),
      steps: 1,
    });
  });

  it("matches native engine on Peano arithmetic and Boolean simplification (differential test)", () => {
    const cases: readonly (readonly [readonly RuleTerm[], Term, number])[] = [
      [peanoRules, term("add", peano(2), peano(3)), 20],
      [peanoRules, term("mul", peano(2), peano(2)), 30],
      [boolRules, term("and", term("not", false), term("or", false, term("not", true))), 20],
      [
        [rl("outer", term("f", term("a")), "root"), rl("inner", term("a"), "child")],
        term("f", term("a")),
        10,
      ],
    ];

    for (const [rules, input, fuel] of cases) {
      const interpreted = runInterpreter(rules, input, fuel);
      const native = runNative(rules, input, fuel);
      expect(interpreted).toMatchObject({
        status: native.status,
        term: native.term,
        steps: native.steps,
        trace: native.trace,
      });
    }
  });

  it("distinguishes unsupported syntax, invalid rules, and driver-limit from stuck", () => {
    expect(runInterpreter([crl("c", "a", "b", () => true)], "a", 5).status).toBe("unsupported");
    expect(runInterpreter([rl("b", bag("a"), bag("b"))], "a", 5).status).toBe("unsupported");
    expect(runInterpreter([rl("q", q("a"), "b")], "a", 5).status).toBe("unsupported");
    expect(runInterpreter([rl("dup", "a", "b"), rl("dup", "b", "c")], "a", 5).status).toBe("invalid");
    expect(runInterpreter([rl("unbound", "a", term("f", v("Z")))], "a", 5)).toMatchObject({
      status: "invalid",
      reason: "unbound-rhs-variable:Z",
    });

    // Driver limit is reported separately from object limit.
    const hitLimit = runInterpreter(peanoRules, term("add", peano(2), peano(2)), 10, 5);
    expect(hitLimit.status).toBe("driver-limit");
  });
});

describe("Reflective Tower (Level 2 self-interpretation)", () => {
  it("interprets the exact Level 1 interpreter rule set at Level 2 for a ground rewrite", () => {
    // Level 0: ground rule ab: a -> b on subject "a" with fuel 2.
    const level0Rules = [rl("ab", "a", "b")];
    const level0Native = runNative(level0Rules, "a", 2);
    expect(level0Native).toMatchObject({ status: "stuck", term: "b", steps: 1 });

    // Level 1: interpreterRules interpreting Level 0.
    const level1Input = buildInterpreterInput(level0Rules, "a", 2);
    expect(level1Input.ok).toBe(true);
    if (!level1Input.ok) return;

    const level1Direct = runInterpreter(level0Rules, "a", 2);
    expect(level1Direct).toMatchObject({ status: "stuck", term: "b", steps: 1 });
    // The step table of the README: 69 interpreter rules, 29 outer steps at Level 1, 21,047 at Level 2.
    expect(interpreterRules).toHaveLength(69);
    expect(level1Direct.driverSteps).toBe(29);

    // Level 2: the EXACT same `interpreterRules` interpreting `interpreterRules` on `level1Input.term`!
    const level1StepsNeeded = level1Direct.driverSteps + 5;
    const level2Result = runInterpreter(
      interpreterRules,
      level1Input.term,
      level1StepsNeeded,
      2_000_000,
    );
    expect(level2Result.status).toBe("stuck");
    if (level2Result.status !== "stuck") return;
    expect(level2Result.driverSteps).toBe(21_047);
    // Level 2's object fuel is Level 1's outer steps + 5 = 34, of which 29 are used.
    expect(level1StepsNeeded).toBe(34);
    expect(level2Result.steps).toBe(29);

    // Decode the Level 1 result produced inside Level 2.
    const decodedFromLevel2 = decodeInterpreterOutput(level2Result.term, level2Result.steps);
    expect(decodedFromLevel2).toMatchObject({
      status: "stuck",
      term: "b",
      steps: 1,
      trace: [{ label: "ab", path: [] }],
    });
  }, 30_000);
});
