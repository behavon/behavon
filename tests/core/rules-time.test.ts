import { expect, it } from "vitest";
import Behavon, { type Model, type Signal, type TypedModelRef } from "behavon";
import { Source, type Events } from "./signal-source";

it.each(["when", "verdict", "resolve", "fold"])("blocks transaction.atomic inside %s", (phase) => {
  const source = Behavon.createModel(Source, undefined);
  const check = (name: string) => {
    if (phase === name) Behavon.transaction.atomic([], () => true);
  };
  const rules = Behavon.createRules({
    signals: { event: true },
    rules: {
      total: {
        facts: { count: Behavon.Fact.fold({ initial: () => 0, on: {
          event: (n: number) => {
            check("fold");
            return n + 1;
          },
        } }) },
        when: () => {
          check("when");
          return true;
        },
        verdict: () => {
          check("verdict");
          return true;
        },
      },
    },
    decisions: {
      use: { rules: ["total"], resolve: () => {
        check("resolve");
        return { result: true, consume: [] };
      } },
    },
  });
  function Owner() {
    const events = Behavon.usePort(source);
    const controller = Behavon.useRules(rules, { signals: { event: events.send } });
    Behavon.useEffect(() => {
      const error = /forbidden during rule evaluation/;
      if (phase === "resolve") expect(() => controller.decide("use")).toThrow(error);
      if (phase === "when" || phase === "verdict") expect(() => controller.ask("total")).toThrow(error);
    }, [controller]);
    return undefined;
  }
  const owner = Behavon.createModel(Owner, undefined);
  if (phase === "fold") expect(() => source.send(1)).toThrow(/forbidden during rule evaluation/);
  owner.dispose();
  source.dispose();
});

const def = Behavon.createRules({
  signals: { event: true },
  rules: {
    total: {
      facts: { sum: Behavon.Fact.fold({ initial: () => 0, on: {
        event: (sum: number, value: number) => sum + value,
      } }) },
      verdict: ({ facts }) => facts.sum as number,
    },
    token: {
      facts: { head: Behavon.Fact.take("event", { count: 1, max: 2, within: 10 }) },
      verdict: ({ facts }) => facts.head[0].payload as number,
    },
    empty: {
      facts: { idle: Behavon.Fact.window("event", { count: 0, within: 10 }) },
      verdict: () => false,
    },
  },
  decisions: {
    use: { rules: ["token"], resolve: (matches, duplicate) => ({
      consume: duplicate ? ["token", "token"] : ["token"], result: matches.token,
    }) },
  },
});
const failing = Behavon.createRules({
  signals: { event: true },
  rules: {
    count: {
      facts: { count: Behavon.Fact.fold({ initial: () => 0, on: {
        event: (n: number, value: number) => {
          if (value === -1) throw new Error("bad event");
          return n + 1;
        },
      } }) },
      verdict: ({ facts }) => facts.count,
    },
  },
});
it("stages across owners before private delivery, preserves FIFO, rollback and expiration", () => {
  let now = 0;
  const clock = { now: () => now };
  const seen: number[] = [];
  const source = Behavon.createModel(Source, undefined);
  function Owner(input: TypedModelRef<Events>) {
    const events = Behavon.usePort(input);
    const rules = Behavon.useRules(def, { signals: { event: events.send } }, { clock });
    const record = Behavon.useCallback(() => {
      const hit = rules.ask("total");
      if (hit.matched) seen.push(hit.value);
    }, [rules]);
    Behavon.useListen(events.send, record);
    return rules;
  }
  function Other(input: TypedModelRef<Events>) {
    const events = Behavon.usePort(input);
    const rules = Behavon.useRules(failing, { signals: { event: events.send } });
    return rules;
  }
  const left = Behavon.createModel(Owner, source);
  const right = Behavon.createModel(Other, source);
  let controller!: ReturnType<typeof Owner>;
  function Reader() {
    const [rules] = Behavon.useModel(left);
    Behavon.useEffect(() => { controller = rules; }, [rules]);
    return undefined;
  }
  const reader = Behavon.createModel(Reader, undefined);
  expect(controller.ask("empty")).toEqual({ matched: true, value: false });
  source.send(1);
  expect(() => source.send(-1)).toThrow("bad event");
  source.send(2);
  source.send(3);
  expect(seen).toEqual([1, 3, 6]);
  expect(() => controller.decide("use", true)).toThrow("consumption");
  expect(controller.decide("use")).toBe(2);
  expect(controller.ask("token")).toEqual({ matched: true, value: 3 });
  now = 10;
  expect(controller.ask("token")).toEqual({ matched: false });
  expect(controller.ask("empty").matched).toBe(true);
  now = 9;
  expect(() => controller.ask("total")).toThrow("clock");
  reader.dispose();
  left.dispose();
  expect(() => controller.ask("total")).toThrow();
  source.send(7);
  expect(seen).toEqual([1, 3, 6]);
  right.dispose();
  source.dispose();
});

it("keeps independent rule memories even when there are no Slot or Listener connections", () => {
  const source = Behavon.createModel(Source, undefined);
  const read: Array<() => unknown> = [];
  function Owner() {
    const events = Behavon.usePort(source);
    const rules = Behavon.useRules(def, { signals: { event: events.send } });
    Behavon.useEffect(() => { read.push(() => rules.decide("use")); }, [rules]);
    return undefined;
  }
  const a = Behavon.createModel(Owner, undefined);
  const b = Behavon.createModel(Owner, undefined);
  source.send(0);
  expect(read[0]()).toBe(0);
  expect(() => read[0]()).toThrow();
  a.dispose();
  expect(read[1]()).toBe(0);
  b.dispose();
  source.dispose();
});

function clockOwner(first: { now(): number }) {
  const source = Behavon.createModel(Source, undefined);
  let controller!: ReturnType<typeof Owner>;
  let setClock!: (clock: { now(): number }) => void;
  function Owner(input: TypedModelRef<Events>) {
    const events = Behavon.usePort(input);
    const [clock, set] = Behavon.useState(first);
    const rules = Behavon.useRules(def, { signals: { event: events.send } }, { clock });
    Behavon.useEffect(() => { controller = rules; setClock = set; }, [rules, set]);
    return rules;
  }
  const owner = Behavon.createModel(Owner, source);
  const swap = async (clock: { now(): number }) => {
    setClock(clock);
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { source, swap, ask: (name: "total" | "token" | "empty") => controller.ask(name), dispose() { owner.dispose(); source.dispose(); } };
}

it("restarts time facts on a replaced rule clock", async () => {
  const rules = clockOwner({ now: () => 1000 });
  rules.source.send(4);
  expect(rules.ask("total")).toEqual({ matched: true, value: 4 });
  expect(rules.ask("token")).toEqual({ matched: true, value: 4 });
  expect(rules.ask("empty")).toEqual({ matched: false });
  await rules.swap({ now: () => 5 });
  expect(rules.ask("total")).toEqual({ matched: true, value: 4 });
  expect(rules.ask("token")).toEqual({ matched: false });
  expect(rules.ask("empty")).toEqual({ matched: true, value: false });
  expect(() => rules.source.send(1)).not.toThrow();
  expect(rules.ask("total")).toEqual({ matched: true, value: 5 });
  expect(rules.ask("token")).toEqual({ matched: true, value: 1 });
  rules.dispose();
});

it("clears time facts when the replaced clock reads higher", async () => {
  const rules = clockOwner({ now: () => 1000 });
  rules.source.send(4);
  expect(rules.ask("token")).toEqual({ matched: true, value: 4 });
  await rules.swap({ now: () => 1003 });
  expect(rules.ask("token")).toEqual({ matched: false });
  expect(rules.ask("total")).toEqual({ matched: true, value: 4 });
  rules.dispose();
});

it("keeps rejecting a backwards reading of the same clock", () => {
  let now = 10;
  const rules = clockOwner({ now: () => now });
  expect(rules.ask("total")).toEqual({ matched: true, value: 0 });
  now = 9;
  expect(() => rules.ask("total")).toThrow("clock");
  expect(() => rules.source.send(1)).toThrow("clock");
  rules.dispose();
});

function foldOwner(signals: Record<string, true>, on: Record<string, (state: number, value: number) => number>) {
  const chained = Behavon.createRules({
    signals,
    rules: {
      total: { facts: { sum: Behavon.Fact.fold({ initial: () => 0, on }) }, verdict: ({ facts }) => facts.sum as number },
    },
  });
  const source = Behavon.createModel(Source, undefined);
  let controller!: { ask(name: "total"): unknown };
  const owner = Behavon.createModel(function Owner(input: TypedModelRef<Events>) {
    const events = Behavon.usePort(input);
    const rules = Behavon.useRules(chained, { signals: Object.fromEntries(Object.keys(signals).map(key => [key, events.send])) });
    Behavon.useEffect(() => { controller = rules; }, [rules]);
    return undefined;
  }, source);
  return { source, ask: () => controller.ask("total"), dispose() { owner.dispose(); source.dispose(); } };
}

it("applies both transitions of one Signal in declaration order", () => {
  const add = { a: (s: number) => s + 1, b: (s: number) => s + 10 };
  for (const signals of [{ a: true, b: true }, { b: true, a: true }] as const) {
    const rules = foldOwner(signals, add);
    rules.source.send(0);
    expect(rules.ask()).toEqual({ matched: true, value: 11 });
    rules.source.send(0);
    expect(rules.ask()).toEqual({ matched: true, value: 22 });
    rules.dispose();
  }
  const ordered = { a: (s: number) => s + 1, b: (s: number) => s * 2 };
  const first = foldOwner({ a: true, b: true }, ordered);
  first.source.send(0);
  expect(first.ask()).toEqual({ matched: true, value: 2 });
  first.dispose();
  const second = foldOwner({ b: true, a: true }, ordered);
  second.source.send(0);
  expect(second.ask()).toEqual({ matched: true, value: 1 });
  second.dispose();
  const three = foldOwner({ a: true, b: true, c: true }, { ...ordered, c: (s: number, value: number) => s + value });
  three.source.send(5);
  expect(three.ask()).toEqual({ matched: true, value: 7 });
  three.dispose();
});

it("cancels both transitions when the second throws", () => {
  const rules = foldOwner({ a: true, b: true }, {
    a: s => s + 1,
    b: (s, value) => {
      if (value === -1) throw new Error("bad event");
      return s + 10;
    },
  });
  rules.source.send(0);
  expect(() => rules.source.send(-1)).toThrow("bad event");
  expect(rules.ask()).toEqual({ matched: true, value: 11 });
  rules.source.send(0);
  expect(rules.ask()).toEqual({ matched: true, value: 22 });
  rules.dispose();
});

it("keeps separate facts on one Signal unchanged", () => {
  const separate = Behavon.createRules({
    signals: { a: true, b: true },
    rules: {
      takes: {
        facts: { x: Behavon.Fact.take("a", { count: 1 }), y: Behavon.Fact.take("b", { count: 1 }) },
        verdict: ({ facts }) => [facts.x.length, facts.y.length],
      },
      folds: {
        facts: {
          x: Behavon.Fact.fold({ initial: () => 0, on: { a: (s: number) => s + 1 } }),
          y: Behavon.Fact.fold({ initial: () => 0, on: { b: (s: number) => s + 10 } }),
        },
        verdict: ({ facts }) => [facts.x, facts.y],
      },
    },
  });
  const source = Behavon.createModel(Source, undefined);
  let controller!: { ask(name: "takes" | "folds"): unknown };
  const owner = Behavon.createModel(function Owner(input: TypedModelRef<Events>) {
    const events = Behavon.usePort(input);
    const rules = Behavon.useRules(separate, { signals: { a: events.send, b: events.send } });
    Behavon.useEffect(() => { controller = rules; }, [rules]);
    return undefined;
  }, source);
  source.send(0);
  expect(controller.ask("takes")).toEqual({ matched: true, value: [1, 1] });
  expect(controller.ask("folds")).toEqual({ matched: true, value: [1, 10] });
  owner.dispose();
  source.dispose();
});

interface AccountEvents {
  deposit: Signal<readonly [number]>;
  withdraw: Signal<readonly [number]>;
  overdue: Signal<readonly [number]>;
}
const accountEvents = Behavon.createPort<AccountEvents>({
  deposit: Behavon.SignalType(), withdraw: Behavon.SignalType(), overdue: Behavon.SignalType(),
});
const Account: Model<undefined, undefined, AccountEvents> = () => {
  const noop = Behavon.useCallback(() => {}, []);
  Behavon.useSignal(accountEvents, "deposit", noop);
  Behavon.useSignal(accountEvents, "withdraw", noop);
  Behavon.useSignal(accountEvents, "overdue", noop);
  Behavon.useExport(accountEvents, "deposit");
  Behavon.useExport(accountEvents, "withdraw");
  Behavon.useExport(accountEvents, "overdue");
  return undefined;
};
const balanceFact = () => Behavon.Fact.fold({ initial: () => 0, on: {
  deposit: (sum: number, amount: number) => sum + amount,
  withdraw: (sum: number, amount: number) => sum - amount,
} });
const overdueFact = () => Behavon.Fact.fold({ initial: () => 0, on: { overdue: (_: number, days: number) => days } });

it("reads a Snapshot premise at every ask and follows each new publication", () => {
  const accountView = Behavon.createId({ $: Behavon.SnapshotType<{ balance: number; overdueDays: number }>() });
  interface BookPort { set: Signal<readonly [number, number]>; ping: Signal }
  const bookPort = Behavon.createPort<BookPort>({ set: Behavon.SignalType(), ping: Behavon.SignalType() });
  const Book: Model<undefined, undefined, BookPort> = () => {
    const [, publish] = Behavon.useSnapshot(accountView);
    const set = Behavon.useCallback((balance: number, overdueDays: number) => { publish({ balance, overdueDays }); }, [publish]);
    const ping = Behavon.useCallback(() => {}, []);
    Behavon.useEffect(() => { publish({ balance: 0, overdueDays: 0 }); }, [publish]);
    Behavon.useSignal(bookPort, "set", set);
    Behavon.useSignal(bookPort, "ping", ping);
    Behavon.useExport(bookPort, "set");
    Behavon.useExport(bookPort, "ping");
    return undefined;
  };
  const policy = Behavon.createRules({
    signals: { ping: true },
    snapshots: { account: true },
    rules: {
      suspended: {
        facts: {},
        when: ({ snapshots }) => snapshots.account.balance < 0 && snapshots.account.overdueDays >= 3,
        verdict: ({ snapshots }) => snapshots.account.balance as number,
      },
    },
  });
  const book = Behavon.createModel(Book, undefined);
  let rules!: { ask(rule: "suspended"): unknown };
  const owner = Behavon.createModel(() => {
    const port = Behavon.usePort(book);
    const controller = Behavon.useRules(policy, { signals: { ping: port.ping }, snapshots: { account: accountView } });
    Behavon.useEffect(() => { rules = controller; }, [controller]);
    return undefined;
  }, undefined);
  expect(rules.ask("suspended")).toEqual({ matched: false });
  book.set(-50, 3);
  expect(rules.ask("suspended")).toEqual({ matched: true, value: -50 });
  book.set(-80, 3);
  expect(rules.ask("suspended")).toEqual({ matched: true, value: -80 });
  book.set(10, 3);
  expect(rules.ask("suspended")).toEqual({ matched: false });
  book.set(-50, 3);
  expect(rules.ask("suspended")).toEqual({ matched: true, value: -50 });
  owner.dispose();
  book.dispose();
});

it("drops a judgment at the next ask and decide once a premise is false, with no release rule", () => {
  const policy = Behavon.createRules({
    signals: { deposit: true, withdraw: true, overdue: true },
    rules: {
      suspended: {
        facts: { balance: balanceFact(), overdueDays: overdueFact() },
        when: ({ facts }) => facts.balance < 0 && facts.overdueDays >= 3,
        verdict: ({ facts }) => facts.balance as number,
      },
    },
    decisions: {
      notice: { rules: ["suspended"], resolve: (matches) => ({
        consume: [], result: matches.suspended === undefined ? "none" : "suspended",
      }) },
    },
  });
  const account = Behavon.createModel(Account, undefined);
  let rules!: { ask(rule: "suspended"): { matched: boolean }; decide(decision: "notice"): unknown };
  const owner = Behavon.createModel(() => {
    const events = Behavon.usePort(account);
    const controller = Behavon.useRules(policy, {
      signals: { deposit: events.deposit, withdraw: events.withdraw, overdue: events.overdue },
    });
    Behavon.useEffect(() => { rules = controller as never; }, [controller]);
    return undefined;
  }, undefined);
  const seen: string[] = [];
  const record = () => seen.push(rules.ask("suspended").matched + "/" + String(rules.decide("notice")));
  record();
  account.withdraw(50);
  record();
  account.overdue(3);
  record();
  account.deposit(200);
  record();
  account.withdraw(500);
  record();
  account.overdue(0);
  record();
  expect(seen).toEqual([
    "false/none", "false/none", "true/suspended", "false/none", "true/suspended", "false/none",
  ]);
  owner.dispose();
  account.dispose();
});

it("throws when a rule's when asks another rule", () => {
  const chained = Behavon.createRules({
    signals: { event: true },
    rules: {
      base: { facts: {}, verdict: () => true },
      derived: {
        facts: {},
        when: () => controller.ask("base").matched,
        verdict: () => true,
      },
    },
  });
  const source = Behavon.createModel(Source, undefined);
  let controller!: { ask(rule: "base" | "derived"): { matched: boolean } };
  const owner = Behavon.createModel(function Owner(input: TypedModelRef<Events>) {
    const events = Behavon.usePort(input);
    const rules = Behavon.useRules(chained, { signals: { event: events.send } });
    Behavon.useEffect(() => { controller = rules as never; }, [rules]);
    return undefined;
  }, source);
  expect(controller.ask("base")).toEqual({ matched: true, value: true });
  expect(() => controller.ask("derived")).toThrow("Commands and reentry are forbidden during rule evaluation");
  owner.dispose();
  source.dispose();
});
