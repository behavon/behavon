import { describe, expect, it } from "vitest";
import {
  bag,
  crl,
  down,
  metaAddRule,
  metaApply,
  metaDelRule,
  metaReplaceRule,
  metaReplaceTerm,
  metaSeq,
  metaStep,
  q,
  rl,
  term,
  up,
  v,
  type MachineController,
  type MachineOptions,
  type MachineRef,
  type MachineTraceEntry,
  type RuleTerm,
  type Term,
} from "behavon";
import { createMachineRuntime, type MachineRuntime } from "../../src/internal/machine/runtime";
import { equalTerms } from "../../src/internal/machine/terms";
import { createTraceRecorder } from "../../src/internal/machine/trace";

function runtime(initial: Term, rules: readonly RuleTerm[], options?: MachineOptions): MachineRuntime {
  return createMachineRuntime({ initial, rules }, undefined, options);
}

function refOf(target: MachineRuntime): MachineRef {
  return [target.controller.get, target.controller];
}

function counted(target: MachineRuntime): { count: number } {
  const counter = { count: 0 };
  target.subscribe(() => {
    counter.count += 1;
  });
  return counter;
}

const chain = [rl("ab", "a", "b"), rl("bc", "b", "c"), rl("cd", "c", "d")];

describe("machine reflection", () => {
  it("round-trips every kind of term through up and down", () => {
    const condition = () => true;
    const samples: Term[] = [
      "text", 1, true, null, undefined, 10n, Symbol.for("s"),
      v("X"),
      term("item", "book", v("Q")),
      bag("a", term("n", 1), "a"),
      q(term("held", v("X"))),
      crl("guarded", term("n", v("X")), "done", condition),
      metaSeq(metaStep("target"), metaAddRule("target", q(rl("ab", "a", "b")))),
    ];
    for (const sample of samples) expect(equalTerms(down(up(sample)), sample)).toBe(true);
    const restored = down(up(crl("guarded", "a", "b", condition))) as RuleTerm;
    expect((restored.args[3] as { native: unknown }).native).toBe(condition);
  });

  it("keeps a variable as data apart from a structure named Var", () => {
    expect(equalTerms(up(v("X")), term("Var", "X"))).toBe(true);
    expect(equalTerms(up(term("Var", "X")), term("Compound", "Var", term("Args", term("Atom", "X"))))).toBe(true);
    expect(equalTerms(down(up(term("Var", "X"))), term("Var", "X"))).toBe(true);
    for (const invalid of ["a", term("Unknown"), term("Var", 1), term("Compound", "op"), term("Atom", v("X"))]) {
      expect(() => down(invalid)).toThrow(/meta representation/);
    }
  });

  it("lets a meta rule rewrite rule data and install the result", () => {
    const target = runtime("a", []);
    const editor = runtime(up(rl("go", "a", "b")), [rl("retarget", term("Atom", "b"), term("Atom", "z"))]);
    expect(editor.controller.rewrite(5)).toMatchObject({ status: "stuck", steps: 1 });
    target.controller.addRule(down(editor.controller.get().term) as RuleTerm);
    expect(target.controller.step()).toEqual({ status: "applied", term: "z", ruleLabel: "go" });
  });
});

describe("machine rule changes", () => {
  it("follows the label contract and keeps the selection order on replace", () => {
    const machine = runtime("a", [rl("first", "a", "one"), rl("second", "a", "two")]).controller;
    expect(() => machine.addRule(rl("first", "x", "y"))).toThrow(/already has a rule labeled 'first'/);
    expect(machine.delRule("missing")).toBe(false);
    expect(machine.replaceRule("missing", rl("missing", "a", "b"))).toBe(false);
    expect(() => machine.replaceRule("first", rl("other", "a", "b"))).toThrow(/keep the label 'first'/);
    expect(machine.replaceRule("first", rl("first", "a", "uno"))).toBe(true);
    expect(machine.get().rules.map((rule) => rule.args[0])).toEqual(["first", "second"]);
    expect(machine.step()).toMatchObject({ term: "uno", ruleLabel: "first" });
    expect(machine.delRule("first")).toBe(true);
    machine.addRule(rl("first", "uno", "again"));
    expect(machine.get().rules.map((rule) => rule.args[0])).toEqual(["second", "first"]);
  });

  it("isolates instances created from one definition and uses a change from the next step", () => {
    const definition = { initial: "a", rules: [rl("ab", "a", "b")] as readonly RuleTerm[] };
    const left = createMachineRuntime(definition, undefined, undefined).controller;
    const right = createMachineRuntime(definition, undefined, undefined).controller;
    left.addRule(rl("bc", "b", "c"));
    expect(definition.rules).toHaveLength(1);
    expect(left.rewrite(5)).toMatchObject({ term: "c", steps: 2 });
    expect(right.rewrite(5)).toMatchObject({ term: "b", steps: 1 });
    // stuck is not terminal: a later rule or term change makes the machine run again.
    right.addRule(rl("bz", "b", "z"));
    expect(right.step()).toMatchObject({ status: "applied", term: "z" });
    right.replaceTerm("a");
    expect(right.step()).toMatchObject({ status: "applied", term: "b" });
  });

  it("rejects a duplicate label and a malformed rule in a definition", () => {
    expect(() => runtime("a", [rl("x", "a", "b"), rl("x", "b", "c")])).toThrow(/declared more than once/);
    expect(() => runtime("a", [term("rule", "x") as RuleTerm])).toThrow(/rule\(label, lhs, rhs, cond\?\)/);
  });
});

describe("machine publication", () => {
  it("keeps the live state ahead of the published state until the policy publishes", () => {
    const everyStep = runtime("a", chain, { notify: "every-step" });
    const onCommit = runtime("a", chain);
    const manual = runtime("a", chain, { notify: "manual" });
    const counts = [counted(everyStep), counted(onCommit), counted(manual)];
    for (const machine of [everyStep, onCommit, manual]) machine.controller.rewrite(10);
    expect(counts.map((counter) => counter.count)).toEqual([3, 1, 0]);
    expect(manual.controller.get().term).toBe("d");
    expect(manual.getPublished().term).toBe("a");
    manual.controller.publish();
    manual.controller.publish();
    expect(counts[2].count).toBe(1);
    expect(manual.getPublished()).toBe(manual.controller.get());
  });

  it("publishes rule and term changes at the end of the command and nothing for a no-op", () => {
    const machine = runtime("a", []);
    const counter = counted(machine);
    const before = machine.controller.get();
    expect(machine.controller.step().status).toBe("stuck");
    expect(machine.controller.delRule("missing")).toBe(false);
    machine.controller.replaceTerm("a");
    machine.controller.publish();
    expect(counter.count).toBe(0);
    expect(machine.controller.get()).toBe(before);
    machine.controller.addRule(rl("ab", "a", "b"));
    machine.controller.replaceTerm("x");
    expect(counter.count).toBe(2);
    expect(machine.getPublished()).not.toBe(before);
    expect(before.rules).toEqual([]);
  });

  it("publishes what was completed before an error and passes the error on", () => {
    const failure = new Error("third step failed");
    const rules = [rl("ab", "a", "b"), rl("bc", "b", "c"), crl("cd", "c", "d", () => { throw failure; })];
    const onCommit = runtime("a", rules);
    const manual = runtime("a", rules, { notify: "manual" });
    const counts = [counted(onCommit), counted(manual)];
    expect(() => onCommit.controller.rewrite(10)).toThrow(failure);
    expect(() => manual.controller.rewrite(10)).toThrow(failure);
    expect(counts.map((counter) => counter.count)).toEqual([1, 0]);
    expect(onCommit.getPublished().term).toBe("c");
    expect(manual.controller.get().term).toBe("c");
    expect(manual.getPublished().term).toBe("a");
  });
});

describe("machine references and meta operations", () => {
  it("lets one machine change another machine's rules and run it", () => {
    const target = runtime("a", []);
    const targetCount = counted(target);
    const meta = runtime("go", [
      rl("drive", "go", metaSeq(metaAddRule("target", q(rl("ab", "a", "b"))), metaStep("target"))),
    ], { modules: { target: refOf(target) } });
    expect(meta.controller.step()).toMatchObject({ status: "applied", ruleLabel: "drive" });
    expect(equalTerms(meta.controller.get().term, term("applied", "ab"))).toBe(true);
    expect(target.controller.get().term).toBe("b");
    // The target follows its own publication policy: one publication per command it received.
    expect(targetCount.count).toBe(2);
  });

  it("replaces each meta operation with its result term", () => {
    const target = runtime("a", [rl("ab", "a", "b")]);
    const results = (operation: Term): Term => {
      const meta = runtime("go", [rl("run", "go", term("result", operation))], { modules: { target: refOf(target) } });
      meta.controller.step();
      return (meta.controller.get().term as { args: readonly Term[] }).args[0];
    };
    expect(equalTerms(results(metaApply("target", "missing")), term("stuck"))).toBe(true);
    expect(equalTerms(results(metaApply("target", "ab")), term("applied", "ab"))).toBe(true);
    expect(results(metaDelRule("target", "missing"))).toBe(false);
    expect(results(metaReplaceRule("target", "ab", q(rl("ab", "b", "c"))))).toBe(true);
    expect(equalTerms(results(metaReplaceTerm("target", term("fresh", 1))), term("ok"))).toBe(true);
    expect(equalTerms(target.controller.get().term, term("fresh", 1))).toBe(true);
    expect(results(metaDelRule("target", "ab"))).toBe(true);
  });

  it("runs meta operations only for the selected right-hand side and never inside a quote", () => {
    const target = runtime("a", [rl("ab", "a", "b")]);
    const modules = { target: refOf(target) };
    const meta = runtime("go", [
      rl("quoted", "go", q(metaStep("target"))),
      rl("live", "go", metaStep("target")),
    ], { modules });
    meta.controller.step();
    expect(equalTerms(meta.controller.get().term, q(metaStep("target")))).toBe(true);
    expect(target.controller.get().term).toBe("a");
    const guarded = runtime("go", [
      crl("never", "go", metaStep("target"), () => false),
      rl("plain", "go", "done"),
    ], { modules });
    guarded.controller.step((candidates) => candidates.length - 1);
    expect(guarded.controller.get().term).toBe("done");
    expect(target.controller.get().term).toBe("a");
  });

  it("keeps a completed change to another machine when a later operation fails", () => {
    const target = runtime("a", []);
    const meta = runtime("go", [
      rl("partial", "go", metaSeq(metaAddRule("target", q(rl("ab", "a", "b"))), metaStep("absent"))),
    ], { modules: { target: refOf(target) } });
    expect(() => meta.controller.step()).toThrow(/no module named 'absent'/);
    expect(meta.controller.get().term).toBe("go");
    expect(target.controller.get().rules).toHaveLength(1);
  });

  it("passes a conditional rule to another machine with its native condition", () => {
    const seen: Term[] = [];
    const rule = crl("small", term("n", v("X")), "small", (bindings) => {
      seen.push(bindings.get("X"));
      return bindings.get("X") === 1;
    });
    const target = runtime(bag(term("n", 2), term("n", 1)), []);
    const meta = runtime(term("install", q(rule)), [
      rl("install", term("install", v("R")), metaAddRule("target", v("R"))),
    ], { modules: { target: refOf(target) } });
    meta.controller.step();
    expect(target.controller.rewrite(5)).toMatchObject({ status: "stuck", steps: 1 });
    expect(equalTerms(target.controller.get().term, bag(term("n", 2), "small"))).toBe(true);
    expect(seen).toContain(2);
  });

  it("reads the live state of a referenced machine in a condition", () => {
    const target = runtime("a", [rl("ab", "a", "b")], { notify: "manual" });
    const watcher = runtime("wait", [
      crl("seen", "wait", "seen", (_bindings, modules) => modules.target[0]().term === "b"),
    ], { modules: { target: refOf(target) } });
    expect(watcher.controller.step().status).toBe("stuck");
    target.controller.step();
    expect(target.getPublished().term).toBe("a");
    expect(watcher.controller.step().status).toBe("applied");
  });

  it("allows only rule changes on a machine whose step is executing", () => {
    const holder: { controller?: MachineController } = {};
    const self: MachineRef = [
      () => holder.controller!.get(),
      new Proxy({}, { get: (_target, key) => holder.controller![key as keyof MachineController] }) as MachineController,
    ];
    const machine = runtime("a", [
      rl("grow", "a", term("b", metaAddRule("self", q(rl("finish", term("b", v("R")), "done"))))),
      rl("rerun", "x", metaStep("self")),
      rl("swap", "y", metaReplaceTerm("self", "z")),
    ], { modules: { self } });
    holder.controller = machine.controller;
    const counter = counted(machine);
    expect(machine.controller.step()).toMatchObject({ status: "applied", ruleLabel: "grow" });
    expect(counter.count).toBe(1);
    expect(machine.controller.get().rules).toHaveLength(4);
    expect(machine.controller.step()).toMatchObject({ status: "applied", term: "done", ruleLabel: "finish" });
    machine.controller.replaceTerm("x");
    expect(() => machine.controller.step()).toThrow(/cannot run step while one of its own steps is executing/);
    expect(machine.controller.get().term).toBe("x");
    machine.controller.replaceTerm("y");
    expect(() => machine.controller.step()).toThrow(/cannot run replaceTerm while one of its own steps is executing/);
    // The failed step left the machine usable.
    machine.controller.replaceTerm(term("b", "again"));
    expect(machine.controller.apply("finish").status).toBe("applied");
  });

  it("rejects a step that comes back through a cycle of references", () => {
    const holder: { controller?: MachineController } = {};
    const lazyA: MachineRef = [
      () => holder.controller!.get(),
      new Proxy({}, { get: (_target, key) => holder.controller![key as keyof MachineController] }) as MachineController,
    ];
    const b = runtime("go", [rl("back", "go", metaStep("a"))], { modules: { a: lazyA } });
    const a = runtime("go", [rl("forth", "go", metaStep("b"))], { modules: { b: refOf(b) } });
    holder.controller = a.controller;
    expect(() => a.controller.step()).toThrow(/while one of its own steps is executing/);
    expect(a.controller.get().term).toBe("go");
    expect(b.controller.get().term).toBe("go");
  });

  it("keeps a referenced machine alive when the referring machine is disposed", () => {
    const target = runtime("a", [rl("ab", "a", "b")]);
    const meta = runtime("go", [rl("run", "go", metaStep("target"))], { modules: { target: refOf(target) } });
    meta.dispose();
    expect(() => meta.controller.get()).toThrow(/disposed during get/);
    expect(() => meta.controller.step()).toThrow(/disposed during step/);
    expect(target.controller.step().status).toBe("applied");
    const second = runtime("go", [rl("run", "go", metaStep("target"))], { modules: { target: refOf(target) } });
    target.dispose();
    expect(() => second.controller.step()).toThrow(/disposed during step/);
    expect(() => runtime("a", [], { modules: { bad: [] as unknown as MachineRef } })).toThrow(/machine reference/);
  });
});

describe("machine trace", () => {
  it("records transitions, changes, meta operations, command ends, and publications", () => {
    const target = runtime("a", [rl("ab", "a", "b")]);
    const machine = runtime(bag("A", "B", "x"), [rl("join", bag("A", "B"), metaStep("target"))], {
      modules: { target: refOf(target) },
      trace: true,
    });
    const live: string[] = [];
    const stop = machine.controller.trace.subscribe((entry) => live.push(entry.kind));
    machine.controller.step();
    machine.controller.addRule(rl("extra", "p", "q"));
    stop();
    machine.controller.step();
    const entries = machine.controller.trace.read();
    expect(entries.map((entry) => entry.kind)).toEqual([
      "meta", "transition", "command-end", "publish", "rule-added", "publish", "command-end",
    ]);
    expect(live).toEqual(["meta", "transition", "command-end", "publish", "rule-added", "publish"]);
    expect(entries[0]).toMatchObject({ operation: "__meta-step__", module: "target" });
    expect(entries[1]).toMatchObject({ ruleLabel: "join", path: [], consumed: [0, 1], rest: ["x"] });
    expect(entries[2]).toMatchObject({ command: "step", reason: "applied", steps: 1 });
    expect(entries[6]).toMatchObject({ command: "step", reason: "stuck", steps: 0 });
  });

  it("bounds the buffer, records errors, and requires the option", () => {
    const failure = new Error("boom");
    const machine = runtime("a", [rl("ab", "a", "b"), crl("bc", "b", "c", () => { throw failure; })], { trace: { limit: 2 } });
    expect(() => machine.controller.rewrite(5)).toThrow(failure);
    const entries = machine.controller.trace.read();
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ kind: "command-end", command: "rewrite", reason: "error", steps: 1, error: failure });
    expect(entries[1]).toEqual({ kind: "publish" });
    const silent = runtime("a", [rl("ab", "a", "b")]);
    silent.controller.step();
    expect(silent.controller.trace.read()).toEqual([]);
    expect(() => silent.controller.trace.subscribe(() => undefined)).toThrow(/trace is not enabled/);
    expect(() => runtime("a", [], { trace: { limit: 0 } })).toThrow(/positive integer/);
  });

  it("keeps the most recent entries oldest first after the bounded buffer wraps several times", () => {
    const rules = [rl("ab", "a", "b"), rl("ba", "b", "a")];
    const full = runtime("a", rules, { trace: true });
    const bounded = runtime("a", rules, { trace: { limit: 3 } });
    const single = runtime("a", rules, { trace: { limit: 1 } });
    // A listener failure is reported, not thrown, so the listener only collects and the test asserts afterwards.
    const seen: { length: number; lastIsEntry: boolean }[] = [];
    bounded.controller.trace.subscribe((entry) => {
      const kept = bounded.controller.trace.read();
      seen.push({ length: kept.length, lastIsEntry: kept[kept.length - 1] === entry });
    });
    // Two entries first, so the three entries of each step do not line up with the limit of three.
    for (const machine of [full, bounded, single]) machine.controller.addRule(rl("extra", "p", "q"));
    for (let i = 0; i < 7; i++) {
      full.controller.step();
      bounded.controller.step();
      single.controller.step();
      const all = full.controller.trace.read();
      expect(bounded.controller.trace.read()).toEqual(all.slice(-3));
      expect(single.controller.trace.read()).toEqual(all.slice(-1));
    }
    expect(full.controller.trace.read().map((entry) => entry.kind).slice(0, 5)).toEqual([
      "rule-added", "publish", "transition", "command-end", "publish",
    ]);
    expect(full.controller.trace.read()).toHaveLength(23);
    expect(seen).toHaveLength(23);
    expect(seen.map((item) => item.length)).toEqual([1, 2, ...new Array<number>(21).fill(3)]);
    expect(seen.every((item) => item.lastIsEntry)).toBe(true);
    const first = bounded.controller.trace.read();
    expect(bounded.controller.trace.read()).not.toBe(first);
    // A limit above 64 drops entries without copying the kept range on every record.
    const wide = runtime("a", rules, { trace: { limit: 70 } });
    const wideFull = runtime("a", rules, { trace: true });
    for (let i = 0; i < 80; i++) {
      wide.controller.step();
      wideFull.controller.step();
      if (i % 7 === 0 || i > 70) expect(wide.controller.trace.read()).toEqual(wideFull.controller.trace.read().slice(-70));
    }
    expect(wideFull.controller.trace.read()).toHaveLength(240);
    expect(wide.controller.trace.read()).toHaveLength(70);
  });

  it("matches the copy-on-overflow recorder for random limits, records, reads, and dispose", () => {
    // Reference: the recorder as it was when every record past the limit copied the kept range (REVIEW-115).
    function reference(limit: number) {
      let entries: MachineTraceEntry[] = [];
      return {
        read: () => entries.slice(),
        record(entry: MachineTraceEntry) {
          entries.push(entry);
          if (entries.length > limit) entries = entries.slice(entries.length - limit);
        },
        dispose() { entries = []; },
      };
    }
    let seed = 115;
    const sameEntries = (left: readonly MachineTraceEntry[], right: readonly MachineTraceEntry[]) =>
      left.length === right.length && left.every((entry, index) => entry === right[index]);
    const random = (bound: number) => {
      seed = (seed + 0x6d2b79f5) | 0;
      let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) % bound;
    };
    for (let round = 0; round < 300; round++) {
      // Limits up to 64 copy the kept range; limits above 64 clear the dropped slot and cut in batches.
      const limit = round % 7 === 0 ? Number.POSITIVE_INFINITY : round % 3 === 0 ? 65 + random(40) : 1 + random(9);
      const expected = reference(limit);
      const recorder = createTraceRecorder(Number.isFinite(limit) ? { limit } : true, () => undefined);
      const heard: MachineTraceEntry[][] = [];
      const expectedHeard: MachineTraceEntry[][] = [];
      recorder.source.subscribe(() => heard.push(recorder.source.read().slice()));
      const batched = limit > 64 && Number.isFinite(limit);
      // A batched limit needs more than two limits of records to cut its cleared prefix at least once.
      const operations = batched ? 3 * limit + random(200) : random(150);
      for (let step = 0; step < operations; step++) {
        const choice = random(20);
        if (choice === 0 && (!batched || random(30) === 0)) {
          expected.dispose();
          recorder.dispose();
          recorder.source.subscribe(() => heard.push(recorder.source.read().slice()));
        } else {
          const entry: MachineTraceEntry = { kind: "publish" };
          expected.record(entry);
          expectedHeard.push(expected.read());
          recorder.record(entry);
          expect(Object.isFrozen(entry)).toBe(true);
        }
        const actual = recorder.source.read();
        const wanted = expected.read();
        expect(actual.length).toBe(wanted.length);
        expect(sameEntries(actual, wanted)).toBe(true);
        expect(Array.isArray(actual)).toBe(true);
        expect(Object.isFrozen(actual)).toBe(false);
      }
      expect(heard.length).toBe(expectedHeard.length);
      expect(heard.every((kept, index) => sameEntries(kept, expectedHeard[index]))).toBe(true);
    }
  });
});
