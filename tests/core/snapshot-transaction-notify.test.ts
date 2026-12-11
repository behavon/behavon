// REVIEW-185: transaction.commit 동안 발행된 Snapshot 의 구독자는 그 commit 이 끝날 때 항목마다 한 번 불린다.
// transaction 을 쓰지 않는 발행은 지금처럼 publish 안에서 바로 부른다. 명세: plan/REVIEW-179/results/investigation/b3-atomic-publish.md
import { describe, expect, it } from "vitest";
import Behavon, { type Model, type ModelInstance, type Signal, type SnapshotRootId } from "behavon";
import { createInspectionCollector, runtimeInspector } from "behavon/inspector";

const states = Behavon.createId({ balance: Behavon.StateType<number>() });
interface AccountPort {
  balance: SnapshotRootId<number>;
  add: Signal<[amount: number, done?: (accepted: boolean) => void]>;
  plain: Signal<[amount: number]>;
  publishNow: Signal<[value: number]>;
}
const accountPort = Behavon.createPort<AccountPort>({
  balance: Behavon.SnapshotType(), add: Behavon.SignalType(), plain: Behavon.SignalType(), publishNow: Behavon.SignalType(),
});
interface AccountInput { readonly initial: number; readonly effect?: (publish: (value: number) => void, balance: number) => void; readonly body?: (balance: number) => void; readonly atomic?: boolean }

const Account: Model<AccountInput, number, AccountPort> = ({ initial, effect, body, atomic }) => {
  const balanceId = Behavon.useExport(accountPort, "balance");
  const [balance, setBalance] = Behavon.useLabelState(states.balance, initial);
  const [, publish] = Behavon.useSnapshot(balanceId);
  body?.(balance);
  Behavon.useEffect(() => {
    if (effect !== undefined) effect(publish, balance);
    else publish(balance);
  }, [balance, publish, effect]);
  const add = Behavon.useCallback((amount: number, done?: (accepted: boolean) => void) => {
    if (atomic) {
      const accepted = Behavon.transaction.atomic([states.balance], ({ get, set }) => {
        if (get(states.balance) + amount < 0) return false;
        set(states.balance, (previous) => previous + amount);
        return true;
      });
      done?.(accepted);
      return;
    }
    const tx = Behavon.createId();
    Behavon.transaction.start(tx, [states.balance]);
    Behavon.transaction.run(tx, ({ set }) => set(states.balance, (previous) => previous + amount));
    Behavon.transaction.commit(tx);
  }, [atomic]);
  Behavon.useSignal(accountPort, "add", add);
  Behavon.useExport(accountPort, "add");
  const plain = Behavon.useCallback((amount: number) => setBalance((previous) => previous + amount), [setBalance]);
  Behavon.useSignal(accountPort, "plain", plain);
  Behavon.useExport(accountPort, "plain");
  const publishNow = Behavon.useCallback((value: number) => {
    callbackTrace?.push("callback:before"); publish(value); callbackTrace?.push("callback:after");
  }, [publish]);
  Behavon.useSignal(accountPort, "publishNow", publishNow);
  Behavon.useExport(accountPort, "publishNow");
  return balance;
};

let callbackTrace: string[] | undefined;
type AccountRef = ModelInstance<AccountInput, number, AccountPort>;
interface BankPort { move: Signal<[amount: number, done?: (accepted: boolean) => void]> }
const bankPort = Behavon.createPort<BankPort>({ move: Behavon.SignalType() });
class Insufficient extends Error {}
const Bank: Model<{ a: AccountRef; b: AccountRef; after?: () => void; atomic?: boolean }, undefined, BankPort> = (input) => {
  const a = Behavon.usePort(input.a);
  const b = Behavon.usePort(input.b);
  const readA = Behavon.getSnapshot(input.a.balance);
  const move = Behavon.useCallback((amount: number, done?: (accepted: boolean) => void) => {
    if (input.atomic) {
      const committed = Behavon.transaction.atomic([], () => {
        b.add(amount);
        let accepted = false;
        a.add(-amount, (ok) => { accepted = ok; });
        return accepted;
      });
      done?.(committed);
      return;
    }
    const tx = Behavon.createId();
    Behavon.transaction.start(tx, []);
    // 6A 와 같은 순서: 받는 쪽에 먼저 넣고, 보내는 쪽이 모자라면 run 안에서 던져 전체를 되돌린다.
    try {
      Behavon.transaction.run(tx, () => {
        b.add(amount);
        if ((readA() ?? 0) < amount) throw new Insufficient("insufficient");
        a.add(-amount);
      });
    } catch (error: unknown) {
      if (error instanceof Insufficient) return;
      throw error;
    }
    Behavon.transaction.commit(tx);
    input.after?.();
  }, [a, b, input, readA]);
  Behavon.useSignal(bankPort, "move", move);
  Behavon.useExport(bankPort, "move");
  return undefined;
};

function setup(options: { a?: Partial<AccountInput>; b?: Partial<AccountInput>; after?: () => void; atomic?: boolean } = {}) {
  const a = Behavon.createModel(Account, { initial: 100, atomic: options.atomic, ...options.a });
  const b = Behavon.createModel(Account, { initial: 100, atomic: options.atomic, ...options.b });
  const bank = Behavon.createModel(Bank, { a, b, after: options.after, atomic: options.atomic });
  const readA = Behavon.getSnapshot(a.balance);
  const readB = Behavon.getSnapshot(b.balance);
  return { a, b, bank, readA, readB, sum: () => readA()! + readB()! };
}

async function flushMicrotasks(turns = 4): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

describe("transaction.atomic Snapshot notifications", () => {
  it("publishes both balances together and suppresses notifications on rejection", () => {
    const s = setup({ atomic: true, b: { initial: 0 } });
    const seen: number[][] = [];
    const read = () => seen.push([s.readA()!, s.readB()!]);
    const offA = Behavon.subscribe(s.a.balance)(read);
    const offB = Behavon.subscribe(s.b.balance)(read);
    const decisions: boolean[] = [];
    s.bank.move(30, (accepted) => decisions.push(accepted));
    s.bank.move(100, (accepted) => decisions.push(accepted));
    expect(decisions).toEqual([true, false]);
    expect(seen).toEqual([[70, 30], [70, 30]]);
    expect([s.readA(), s.readB()]).toEqual([70, 30]);
    offA();
    offB();
    s.bank.dispose();
    s.a.dispose();
    s.b.dispose();
  });

  it("preserves both balances after a subscriber throws", () => {
    const s = setup({ atomic: true });
    const failure = new Error("subscriber");
    const off = Behavon.subscribe(s.a.balance)(() => { throw failure; });
    expect(() => s.bank.move(1)).toThrow(failure);
    expect([s.readA(), s.readB()]).toEqual([99, 101]);
    off();
    s.bank.dispose();
    s.a.dispose();
    s.b.dispose();
  });

  it("defers notifications from a second root opened in a commit Effect", () => {
    const inner = setup({ atomic: true });
    let armed = false;
    const outer = setup({ atomic: true, b: { effect: (publish, balance) => {
      publish(balance);
      if (armed) {
        armed = false;
        inner.bank.move(5);
      }
    } } });
    const seen: number[][] = [];
    const read = () => seen.push([outer.readA()!, outer.readB()!, inner.readA()!, inner.readB()!]);
    const offs = [outer.a, outer.b, inner.a, inner.b].map((account) => Behavon.subscribe(account.balance)(read));
    armed = true;
    outer.bank.move(1);
    expect(seen).toEqual(Array(4).fill([99, 101, 95, 105]));
    offs.forEach((off) => off());
    for (const s of [outer, inner]) {
      s.bank.dispose();
      s.a.dispose();
      s.b.dispose();
    }
  });
});

describe("transaction.commit 이 끝날 때 Snapshot 구독자에게 알린다", () => {
  it("[바뀜] 함께 확정된 두 Model 의 Snapshot 은 구독자에게 함께 바뀐 값으로만 보인다", () => {
    const sums: number[] = [];
    const s = setup();
    const offA = Behavon.subscribe(s.a.balance)(() => sums.push(s.sum()));
    const offB = Behavon.subscribe(s.b.balance)(() => sums.push(s.sum()));
    s.bank.move(1);
    expect(sums).toEqual([200, 200]);
    expect([s.readA(), s.readB()]).toEqual([99, 101]);
    offA(); offB(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });

  it("[바뀜] 구독자는 commit 의 Effect 가 모두 끝난 뒤, commit 이 반환하기 전에 불린다", () => {
    const trace: string[] = [];
    const effect = (name: string) => (publish: (value: number) => void, balance: number) => {
      trace.push(`${name}:before`); publish(balance); trace.push(`${name}:after`);
    };
    const s = setup({ a: { effect: effect("a") }, b: { effect: effect("b") }, after: () => trace.push("commit-returned") });
    const offA = Behavon.subscribe(s.a.balance)(() => trace.push("notify:a"));
    const offB = Behavon.subscribe(s.b.balance)(() => trace.push("notify:b"));
    trace.length = 0;
    s.bank.move(1);
    expect(trace).toEqual(["b:before", "b:after", "a:before", "a:after", "notify:b", "notify:a", "commit-returned"]);
    offA(); offB(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });

  it("[바뀜] commit 동안 같은 Snapshot 에 여러 번 발행하면 마지막 값으로 한 번만 알린다", () => {
    const seen: number[] = [];
    const s = setup({ a: { effect: (publish, balance) => { publish(balance * 10); publish(balance); } } });
    const off = Behavon.subscribe(s.a.balance)(() => seen.push(s.readA()!));
    s.bank.move(1);
    expect(seen).toEqual([99]);
    off(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });

  it("[바뀜] commit 전후로 값이 같은 Snapshot 은 알리지 않는다", () => {
    let calls = 0;
    const s = setup({ a: { effect: (publish) => { publish(-1); publish(7); } } });
    const off = Behavon.subscribe(s.a.balance)(() => { calls += 1; });
    s.bank.move(1);
    expect(s.readA()).toBe(7);
    expect(calls).toBe(0);
    off(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });

  it("[바뀜] 구독자가 던지면 commit 이 그 오류를 던지고, Model 은 종료되지 않으며, 다른 Snapshot 의 구독자는 알림을 받는다", () => {
    const failure = new Error("subscriber failure");
    const seen: string[] = [];
    const s = setup();
    const offB = Behavon.subscribe(s.b.balance)(() => { throw failure; });
    const offA = Behavon.subscribe(s.a.balance)(() => seen.push(`a:${s.readA()}:${s.readB()}`));
    expect(() => s.bank.move(1)).toThrow(failure);
    expect(seen).toEqual(["a:99:101"]);
    expect(() => s.b.add).not.toThrow();
    expect(() => s.a.add).not.toThrow();
    offA(); offB(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });

  it("[바뀜] 두 Snapshot 의 구독자가 모두 던지면 commit 은 AggregateError 로 둘 다 던진다", () => {
    const first = new Error("first"), second = new Error("second");
    const s = setup();
    const offB = Behavon.subscribe(s.b.balance)(() => { throw first; });
    const offA = Behavon.subscribe(s.a.balance)(() => { throw second; });
    let thrown: unknown;
    try { s.bank.move(1); } catch (error: unknown) { thrown = error; }
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toEqual([first, second]);
    offA(); offB(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });

  it("[바뀜] commit 의 Effect 안에서 다른 root transaction 을 확정해도 알림은 가장 바깥 commit 이 끝날 때 나간다", () => {
    const inner = setup();
    let armed = false;
    const outer = setup({ b: { effect: (publish, balance) => { publish(balance); if (armed) { armed = false; inner.bank.move(5); } } } });
    const seen: string[] = [];
    const view = () => `${outer.sum()}/${inner.sum()}`;
    const offs = [
      Behavon.subscribe(outer.a.balance)(() => seen.push(`outer-a ${view()}`)),
      Behavon.subscribe(outer.b.balance)(() => seen.push(`outer-b ${view()}`)),
      Behavon.subscribe(inner.a.balance)(() => seen.push(`inner-a ${view()}`)),
      Behavon.subscribe(inner.b.balance)(() => seen.push(`inner-b ${view()}`)),
    ];
    armed = true;
    outer.bank.move(1);
    expect(seen).toEqual(["outer-b 200/200", "inner-b 200/200", "inner-a 200/200", "outer-a 200/200"]);
    offs.forEach((off) => off());
    for (const s of [outer, inner]) { s.bank.dispose(); s.a.dispose(); s.b.dispose(); }
  });

  it("[바뀜] commit 의 Effect 가 던져 Model 이 종료되면 그 Model 의 Snapshot 은 알리지 않고, 남은 Model 의 Snapshot 은 알린다", () => {
    const failure = new Error("effect failure");
    let armed = false;
    const seen: string[] = [];
    const s = setup({ b: { effect: (publish, balance) => { publish(balance); if (armed) throw failure; } } });
    const offB = Behavon.subscribe(s.b.balance)(() => seen.push("b"));
    const offA = Behavon.subscribe(s.a.balance)(() => seen.push(`a:${s.readA()}`));
    armed = true;
    expect(() => s.bank.move(1)).toThrow(failure);
    expect(seen).toEqual(["a:99"]);
    expect(() => s.b.add).toThrow();
    offA(); offB(); s.bank.dispose(); s.a.dispose();
  });

  it("[바뀜] 6A 식으로 성공 이체와 거부 이체를 섞어 반복해도 직접 구독자는 어긋난 합계를 한 번도 보지 않는다", () => {
    let checks = 0;
    let mismatches = 0;
    const s = setup();
    const check = () => { checks += 1; if (s.sum() !== 200) mismatches += 1; };
    const offA = Behavon.subscribe(s.a.balance)(check);
    const offB = Behavon.subscribe(s.b.balance)(check);
    let accepted = 0;
    for (let i = 1; i <= 100; i += 1) {
      const before = s.readA();
      s.bank.move(i % 5 === 0 ? 100_000 : 1);
      if (s.readA() !== before) accepted += 1;
    }
    expect(accepted).toBe(80);
    expect(checks).toBe(160);
    expect(mismatches).toBe(0);
    expect([s.readA(), s.readB()]).toEqual([20, 180]);
    offA(); offB(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });

  it("[바뀜] 알림을 받은 listener 가 다시 transaction 을 확정해도 모든 listener 는 전부 바뀐 값만 보고, 같은 값으로 두 번 불리지 않는다", () => {
    const seen: string[] = [];
    const s = setup();
    let once = true;
    const offB = Behavon.subscribe(s.b.balance)(() => {
      seen.push(`b ${s.readA()}/${s.readB()}`);
      if (once) { once = false; s.bank.move(10); seen.push("inner-returned"); }
    });
    const offA = Behavon.subscribe(s.a.balance)(() => seen.push(`a ${s.readA()}/${s.readB()}`));
    s.bank.move(1);
    expect(seen).toEqual(["b 99/101", "a 89/111", "b 89/111", "inner-returned"]);
    offA(); offB(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });

  it("[바뀜] commit 의 Effect 가 함께 확정된 다른 Model 을 종료하면 그 Model 의 Snapshot 은 알리지 않는다", () => {
    const seen: string[] = [];
    let armed = false;
    const holder: { b?: AccountRef } = {};
    const s = setup({ a: { effect: (publish, balance) => { publish(balance); if (armed) { armed = false; holder.b!.dispose(); } } } });
    holder.b = s.b;
    const offB = Behavon.subscribe(s.b.balance)(() => seen.push("b"));
    const offA = Behavon.subscribe(s.a.balance)(() => seen.push(`a:${s.readA()}`));
    armed = true;
    s.bank.move(1);
    expect(seen).toEqual(["a:99"]);
    expect(() => s.b.add).toThrow();
    offA(); offB(); s.bank.dispose(); s.a.dispose();
  });

  it("[유지] 알림을 받은 listener 가 아직 알림을 받지 않은 다른 listener 의 구독을 해제하면 그 listener 는 불리지 않는다", () => {
    const seen: string[] = [];
    const s = setup();
    let offA: () => void = () => undefined;
    const offB = Behavon.subscribe(s.b.balance)(() => { seen.push("b"); offA(); });
    offA = Behavon.subscribe(s.a.balance)(() => seen.push("a"));
    s.bank.move(1);
    expect(seen).toEqual(["b"]);
    offB(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });

  it("[유지] 알림을 받은 listener 가 setter 를 부르면 그 Model 은 다음 microtask 에 다시 평가된다", async () => {
    const seen: string[] = [];
    const s = setup();
    let once = true;
    const offB = Behavon.subscribe(s.b.balance)(() => { if (once) { once = false; s.a.plain(1000); } });
    const offA = Behavon.subscribe(s.a.balance)(() => seen.push(`a:${s.readA()}`));
    s.bank.move(1);
    expect(seen).toEqual(["a:99"]);
    await flushMicrotasks();
    expect(seen).toEqual(["a:99", "a:1099"]);
    offA(); offB(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });

  it("[유지] commit 의 평가가 실패하면 Effect 가 돌지 않으므로 알림도 없다", () => {
    const failure = new Error("evaluation failure");
    let armed = false;
    let calls = 0;
    const s = setup({ a: { body: () => { if (armed) throw failure; } } });
    const offB = Behavon.subscribe(s.b.balance)(() => { calls += 1; });
    armed = true;
    expect(() => s.bank.move(1)).toThrow(failure);
    expect(calls).toBe(0);
    expect(s.readB()).toBe(100);
    offB(); s.bank.dispose(); s.b.dispose();
  });

  it("[유지] 거부되어 되돌린 transaction 은 알리지 않는다", () => {
    let calls = 0;
    const s = setup();
    const off = Behavon.subscribe(s.b.balance)(() => { calls += 1; });
    const Rejecting: Model<AccountRef, undefined, BankPort> = (account) => {
      const port = Behavon.usePort(account);
      const move = Behavon.useCallback((amount: number) => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, []);
        Behavon.transaction.run(tx, () => { port.add(amount); });
        Behavon.transaction.rollback(tx);
      }, [port]);
      Behavon.useSignal(bankPort, "move", move);
      Behavon.useExport(bankPort, "move");
      return undefined;
    };
    const rejecting = Behavon.createModel(Rejecting, s.b);
    rejecting.move(5);
    expect(calls).toBe(0);
    expect(s.readB()).toBe(100);
    off(); rejecting.dispose(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });
});

describe("transaction 을 쓰지 않는 발행은 지금처럼 바로 알린다", () => {
  it("[유지] 일반 setter 로 다시 평가된 Model 의 Effect 에서는 publish 다음 줄보다 구독자가 먼저 불린다", async () => {
    const trace: string[] = [];
    const a = Behavon.createModel(Account, {
      initial: 0,
      effect: (publish, balance) => { trace.push("before"); publish(balance); trace.push("after"); publish(balance + 0.5); },
    });
    const read = Behavon.getSnapshot(a.balance);
    const off = Behavon.subscribe(a.balance)(() => trace.push(`notify:${read()}`));
    trace.length = 0;
    a.plain(1);
    await flushMicrotasks();
    expect(trace).toEqual(["before", "notify:1", "after", "notify:1.5"]);
    off(); a.dispose();
  });

  it("[유지] 일반 setter 경로에서 구독자가 던진 오류는 publish 를 부른 Effect 가 잡을 수 있다", async () => {
    const failure = new Error("subscriber failure");
    const caught: unknown[] = [];
    const a = Behavon.createModel(Account, {
      initial: 0,
      effect: (publish, balance) => { try { publish(balance); } catch (error: unknown) { caught.push(error); } },
    });
    const off = Behavon.subscribe(a.balance)(() => { throw failure; });
    a.plain(1);
    await flushMicrotasks();
    expect(caught).toEqual([failure]);
    off(); a.dispose();
  });

  it("[유지] callback 에서 직접 발행하면 publish 다음 줄보다 구독자가 먼저 불린다", () => {
    const a = Behavon.createModel(Account, { initial: 0 });
    const trace: string[] = [];
    const read = Behavon.getSnapshot(a.balance);
    const off = Behavon.subscribe(a.balance)(() => trace.push(`notify:${read()}`));
    callbackTrace = trace;
    try { a.publishNow(7); } finally { callbackTrace = undefined; }
    expect(trace).toEqual(["callback:before", "notify:7", "callback:after"]);
    off(); a.dispose();
  });

  it("[유지] createModel 의 첫 Effect 에서 발행하면 publish 다음 줄보다 구독자가 먼저 불린다", () => {
    const shared = Behavon.createId(Behavon.SnapshotType<number>());
    const Holder = (): undefined => { Behavon.useSnapshot(shared); return undefined; };
    const holder = Behavon.createModel(Holder, undefined);
    const trace: string[] = [];
    const off = Behavon.subscribe(shared)(() => trace.push("notify"));
    const First = (): undefined => {
      const [, publish] = Behavon.useSnapshot(shared);
      Behavon.useEffect(() => { trace.push("before"); publish(1); trace.push("after"); }, [publish]);
      return undefined;
    };
    const first = Behavon.createModel(First, undefined);
    expect(trace).toEqual(["before", "notify", "after"]);
    off(); first.dispose(); holder.dispose();
  });

  it("[유지] transaction 없이 따로 확정되는 두 Model 은 차례로 알린다", async () => {
    const sums: number[] = [];
    const s = setup();
    const offA = Behavon.subscribe(s.a.balance)(() => sums.push(s.sum()));
    const offB = Behavon.subscribe(s.b.balance)(() => sums.push(s.sum()));
    s.b.plain(1); s.a.plain(-1);
    await flushMicrotasks();
    expect(sums).toEqual([201, 200]);
    offA(); offB(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
  });
});

describe("Inspector 의 인과 기록", () => {
  it("[유지] transaction.commit 의 Effect 가 발행한 Snapshot 을 읽는 Model 의 평가에서 거꾸로 따라가면 발행과 Signal 에 닿는다", async () => {
    const Mirror = (id: SnapshotRootId<number>): number | undefined => {
      const value = Behavon.useSyncExternalStore(Behavon.subscribe(id), Behavon.getSnapshot(id));
      return value;
    };
    const collector = createInspectionCollector();
    const s = setup();
    const mirror = Behavon.createModel(Mirror, s.a.balance);
    await flushMicrotasks();
    try {
      const bankId = runtimeInspector.getModelId(s.bank) as number;
      const aId = runtimeInspector.getModelId(s.a) as number;
      const mirrorId = runtimeInspector.getModelId(mirror) as number;
      collector.clear();
      s.bank.move(1);
      await flushMicrotasks();

      const signals = collector.getSignalHistory({ modelId: bankId, signal: "move" });
      expect(signals).toHaveLength(1);
      const published = collector.getEvents((event) => event.type === "snapshot-published" && event.modelId === aId);
      expect(published).toHaveLength(1);
      const committed = collector.getEvents((event) => event.type === "transaction-committed" && !event.nested);
      expect(committed).toHaveLength(1);

      const mirrorEvals = collector.getEvaluationHistory(mirrorId);
      expect(mirrorEvals).toHaveLength(1);
      expect(mirrorEvals[0]?.causes[0]?.kind).toBe("external-store");
      // 구독자 쪽 평가의 원인은 그 Snapshot 을 발행한 operation 이어야 한다.
      expect(mirrorEvals[0]?.causes[0]?.operationId).toBe(published[0]!.operationId);
      const backward = collector.traceBackward(mirrorEvals[0]!.operationId).nodes.map((node) => node.operationId);
      expect(backward).toContain(published[0]!.operationId);
      expect(backward).toContain(signals[0]!.operationId);
      expect(Behavon.getSnapshot(s.a.balance)()).toBe(99);
    } finally {
      collector.disconnect();
      mirror.dispose(); s.bank.dispose(); s.a.dispose(); s.b.dispose();
    }
  });
});
