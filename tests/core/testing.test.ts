import { describe, expect, it, vi } from "vitest";
import Behavon, { rl, type Model, type Signal, type Slot, type SnapshotRootId, type TypedModelRef } from "behavon";
import { runtimeInspector } from "behavon/inspector";
import { Deadline, type DeadlinePort, Heartbeat, type HeartbeatPort } from "behavon/time";
import { createTestDriver, createVirtualClock, drain } from "behavon/testing";

interface CounterPort {
  add: Signal<[delta: number]>;
  failSync: Signal<[message: string]>;
  snap: SnapshotRootId<number>;
}

const counterPort = Behavon.createPort<CounterPort>({
  add: Behavon.SignalType(),
  failSync: Behavon.SignalType(),
  snap: Behavon.SnapshotType(),
});

const CounterModel: Model<{ initial: number; effectLog?: number[] }, number, CounterPort> = (input) => {
  const [count, setCount] = Behavon.useState(input.initial);
  const snapId = Behavon.useExport(counterPort, "snap");
  const [, publish] = Behavon.useSnapshot(snapId);

  const add = Behavon.useCallback((delta: number) => {
    setCount((prev) => prev + delta);
  }, []);

  const failSync = Behavon.useCallback((message: string) => {
    throw new Error(message);
  }, []);

  Behavon.useEffect(() => {
    publish(count);
    input.effectLog?.push(count);
  }, [count, publish, input.effectLog]);

  Behavon.useSignal(counterPort, "add", add);
  Behavon.useSignal(counterPort, "failSync", failSync);
  Behavon.useExport(counterPort, "add");
  Behavon.useExport(counterPort, "failSync");
  return count;
};

const EchoInputModel: Model<number, number> = (input) => input;

interface ExplodingPort {
  trigger: Signal<[]>;
}

const explodingPort = Behavon.createPort<ExplodingPort>({
  trigger: Behavon.SignalType(),
});

const ExplodingModel: Model<{ boom: Error }, number, ExplodingPort> = (input) => {
  const [failed, setFailed] = Behavon.useState(false);
  const trigger = Behavon.useCallback(() => {
    setFailed(true);
  }, []);
  Behavon.useSignal(explodingPort, "trigger", trigger);
  Behavon.useExport(explodingPort, "trigger");
  if (failed) {
    throw input.boom;
  }
  return 0;
};

const commitStates = Behavon.createId({ failed: Behavon.StateType<boolean>() });

interface CommitFailurePort {
  commitFailure: Signal<[]>;
}

const commitFailurePort = Behavon.createPort<CommitFailurePort>({
  commitFailure: Behavon.SignalType(),
});

const CommitFailureModel: Model<{ boom: Error }, number, CommitFailurePort> = (input) => {
  const [failed] = Behavon.useLabelState(commitStates.failed, false);
  const commitFailure = Behavon.useCallback(() => {
    const id = Behavon.createId();
    Behavon.transaction.start(id, [commitStates.failed]);
    Behavon.transaction.run(id, ({ set }) => {
      set(commitStates.failed, true);
    });
    Behavon.transaction.commit(id);
  }, []);
  Behavon.useSignal(commitFailurePort, "commitFailure", commitFailure);
  Behavon.useExport(commitFailurePort, "commitFailure");
  if (failed) {
    throw input.boom;
  }
  return 0;
};

const AlwaysThrowsModel: Model<Error, number> = (boom) => {
  throw boom;
};

interface AsyncFuturePort {
  run: Signal<[mode: "triple-await" | "open"]>;
}

const asyncFuturePort = Behavon.createPort<AsyncFuturePort>({
  run: Behavon.SignalType(),
});

const AsyncFutureModel: Model<{ openPromise: Promise<string> }, { status: string; value?: string }, AsyncFuturePort> = (input) => {
  const future = Behavon.useFuture(async (mode: "triple-await" | "open") => {
    if (mode === "open") {
      return await input.openPromise;
    }
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    return "done-after-3-awaits";
  }, { concurrency: "latest" });

  const run = Behavon.useCallback((mode: "triple-await" | "open") => {
    void future.start(mode).catch(() => undefined);
  }, [future]);

  Behavon.useSignal(asyncFuturePort, "run", run);
  Behavon.useExport(asyncFuturePort, "run");

  const snap = future.snapshot();
  return snap.status === "fulfilled"
    ? { status: snap.status, value: snap.value }
    : { status: snap.status };
};

interface AsyncSlotPort {
  fire: Signal<[error: Error]>;
  handle: Slot<[error: Error]>;
}

const asyncSlotPort = Behavon.createPort<AsyncSlotPort>({
  fire: Behavon.SignalType(),
  handle: Behavon.SlotType(),
});

const AsyncSlotModel: Model<undefined, number, AsyncSlotPort> = () => {
  const [count, setCount] = Behavon.useState(0);
  const onFire = Behavon.useCallback((_error: Error) => {
    setCount((prev) => prev + 1);
  }, []);
  const onHandle = Behavon.useCallback(async (error: Error) => {
    throw error;
  }, []);
  const fire = Behavon.useSignal(asyncSlotPort, "fire", onFire);
  const handle = Behavon.useSlot(asyncSlotPort, "handle", onHandle);
  Behavon.useConnect(fire, handle);
  Behavon.useExport(asyncSlotPort, "fire");
  return count;
};

const TracedChain = Behavon.createMachine({
  initial: (input: string) => input,
  rules: [rl("ab", "a", "b"), rl("bc", "b", "c")],
});

interface TracedPort {
  advance: Signal<[]>;
}

const tracedPort = Behavon.createPort<TracedPort>({
  advance: Behavon.SignalType(),
});

const TracedMachineModel: Model<{ failure: Error }, unknown, TracedPort> = (input) => {
  const [meta, machine] = Behavon.useMachine(TracedChain, "a", { trace: true });
  const advance = Behavon.useCallback(() => {
    machine.step();
  }, [machine]);
  Behavon.useEffect(() => machine.trace.subscribe((entry) => {
    if (entry.kind === "publish" && machine.get().term === "b") throw input.failure;
  }), [machine, input.failure]);
  Behavon.useSignal(tracedPort, "advance", advance);
  Behavon.useExport(tracedPort, "advance");
  return meta.term;
};

const ChainedDeadlineModel: Model<{ deadline: TypedModelRef<DeadlinePort>; times: number[] }, number> = (input) => {
  const [count, setCount] = Behavon.useState(0);
  const port = Behavon.usePort(input.deadline);
  const onExpired = Behavon.useCallback((event: { dueAt: number; now: number }) => {
    input.times.push(event.now);
    setCount((prev) => prev + 1);
  }, [input.times]);
  Behavon.useListen(port.expired, onExpired);
  Behavon.useEffect(() => {
    if (count < 3) {
      input.deadline.armAt((count + 1) * 100);
    }
  }, [count, input.deadline]);
  return count;
};

const HeartbeatObserverModel: Model<{ beat: TypedModelRef<HeartbeatPort>; sequences: number[] }, number> = (input) => {
  const [last, setLast] = Behavon.useState(0);
  const port = Behavon.usePort(input.beat);
  const onTick = Behavon.useCallback((event: { sequence: number }) => {
    input.sequences.push(event.sequence);
    setLast(event.sequence);
  }, [input.sequences]);
  Behavon.useListen(port.tick, onTick);
  return last;
};

describe("behavon/testing: createTestDriver", () => {
  it("resolves step() after re-evaluation and Effects, updating Snapshot and reporting changed: true", async () => {
    const effectLog: number[] = [];
    const driver = createTestDriver(CounterModel, { initial: 10, effectLog });
    expect(driver.output).toBe(10);
    expect(driver.alive).toBe(true);
    expect(Behavon.getSnapshot(driver.ref.snap)()).toBe(10);

    const res = await driver.step(() => {
      driver.ref.add(5);
    });
    expect(res).toEqual({ output: 15, previous: 10, changed: true });
    expect(driver.output).toBe(15);
    expect(Behavon.getSnapshot(driver.ref.snap)()).toBe(15);
    expect(effectLog).toEqual([10, 15]);

    driver.dispose();
    expect(driver.alive).toBe(false);
  });

  it("reports changed: false when output is not committed", async () => {
    const driver = createTestDriver(CounterModel, { initial: 7 });
    const res = await driver.step(() => {
      driver.ref.add(0);
    });
    expect(res).toEqual({ output: 7, previous: 7, changed: false });
    driver.dispose();
  });

  it("drains pending updates with no-argument step() after setInput", async () => {
    const driver = createTestDriver(CounterModel, { initial: 1 });
    driver.setInput({ initial: 2 });
    const res = await driver.step();
    expect(res.output).toBe(1);
    expect(res.changed).toBe(false);

    driver.ref.add(3);
    const res2 = await driver.step();
    expect(res2).toEqual({ output: 4, previous: 1, changed: true });
    driver.dispose();
  });

  it("delivers setInput values and functional updates to the target Model", async () => {
    const driver = createTestDriver(EchoInputModel, 1);
    driver.setInput(2);
    expect(driver.output).toBe(1);
    expect(await driver.step()).toEqual({ output: 2, previous: 1, changed: true });

    driver.setInput((previous) => previous + 1);
    expect(await driver.step()).toEqual({ output: 3, previous: 2, changed: true });

    expect(await driver.step()).toEqual({ output: 3, previous: 3, changed: false });
    driver.dispose();
  });

  it("applies several setInput calls before one step() in call order", async () => {
    const driver = createTestDriver(EchoInputModel, 1);
    driver.setInput(2);
    driver.setInput((previous) => previous + 1);
    driver.setInput((previous) => previous * 10);
    expect(await driver.step()).toEqual({ output: 30, previous: 1, changed: true });
    driver.dispose();
  });

  it("reports changed: true when the output changed and returned within one step()", async () => {
    const driver = createTestDriver(EchoInputModel, 1);
    const res = await driver.step(async () => {
      driver.setInput(2);
      await drain();
      expect(driver.output).toBe(2);
      driver.setInput(1);
    });
    expect(res).toEqual({ output: 1, previous: 1, changed: true });
    driver.dispose();
  });

  it("supports async action functions in step()", async () => {
    const driver = createTestDriver(CounterModel, { initial: 0 });
    const res = await driver.step(async () => {
      await Promise.resolve();
      driver.ref.add(2);
      await Promise.resolve();
      driver.ref.add(3);
    });
    expect(res).toEqual({ output: 5, previous: 0, changed: true });
    driver.dispose();
  });

  it("rejects with synchronous Signal error while keeping driver alive for subsequent steps", async () => {
    const driver = createTestDriver(CounterModel, { initial: 1 });
    await expect(driver.step(() => {
      driver.ref.failSync("sync boom");
    })).rejects.toThrow("sync boom");

    expect(driver.alive).toBe(true);
    const next = await driver.step(() => {
      driver.ref.add(4);
    });
    expect(next).toEqual({ output: 5, previous: 1, changed: true });
    driver.dispose();
  });

  it("captures scheduled re-evaluation failure once without leaking to uncaughtException", async () => {
    const boom = new Error("scheduled boom");
    const leaked: unknown[] = [];
    const onUncaught = (err: unknown) => {
      leaked.push(err);
    };
    process.on("uncaughtException", onUncaught);

    const driver = createTestDriver(ExplodingModel, { boom });
    try {
      await expect(driver.step(() => {
        driver.ref.trigger();
      })).rejects.toBe(boom);

      await drain();
      expect(leaked).toEqual([]);
      expect(driver.alive).toBe(false);
      await expect(driver.step()).rejects.toThrow(/disposed/i);
      expect(() => driver.setInput({ boom })).toThrow(/disposed/i);
      expect(() => driver.dispose()).not.toThrow();
    } finally {
      process.off("uncaughtException", onUncaught);
      driver.dispose();
    }
  });

  it("makes dispose() idempotent after normal disposal and after error termination", () => {
    const driver = createTestDriver(CounterModel, { initial: 0 });
    driver.dispose();
    expect(() => driver.dispose()).not.toThrow();
    expect(driver.alive).toBe(false);
  });

  it("rethrows initial evaluation error directly and leaks 0 Models", () => {
    const before = runtimeInspector.getModels().length;
    const boom = new Error("initial boom");
    expect(() => createTestDriver(AlwaysThrowsModel, boom)).toThrow(boom);
    expect(runtimeInspector.getModels().length).toBe(before);
  });

  it("sees a 3-await useFuture fulfilled while leaving an open Promise pending without hanging", async () => {
    let resolveOpen!: (value: string) => void;
    const openPromise = new Promise<string>((resolve) => {
      resolveOpen = resolve;
    });
    const driver = createTestDriver(AsyncFutureModel, { openPromise });

    const settled = await driver.step(() => {
      driver.ref.run("triple-await");
    });
    expect(settled.output).toEqual({ status: "fulfilled", value: "done-after-3-awaits" });

    const pending = await driver.step(() => {
      driver.ref.run("open");
    });
    expect(pending.output).toEqual({ status: "pending" });

    resolveOpen("late");
    driver.dispose();
  });

  it("resolves step() and leaves a connected async Slot rejection to the host", async () => {
    const slotErr = new Error("async slot failure");
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    // The runner's own listeners would fail the whole run on this expected rejection.
    const runnerListeners = process.listeners("unhandledRejection");
    const driver = createTestDriver(AsyncSlotModel, undefined);
    process.removeAllListeners("unhandledRejection");
    process.on("unhandledRejection", onUnhandled);
    try {
      const res = await driver.step(() => {
        driver.ref.fire(slotErr);
      });
      await drain();
      expect(res).toEqual({ output: 1, previous: 0, changed: true });
      expect(unhandled).toHaveLength(1);
      expect(unhandled[0]).toBe(slotErr);
      expect(driver.alive).toBe(true);
    } finally {
      process.off("unhandledRejection", onUnhandled);
      for (const listener of runnerListeners) process.on("unhandledRejection", listener);
      driver.dispose();
    }
  });

  it("captures an uncaught error that does not terminate the target and keeps the driver usable", async () => {
    const failure = new Error("trace listener failure");
    const driver = createTestDriver(TracedMachineModel, { failure });

    await expect(driver.step(() => {
      driver.ref.advance();
    })).rejects.toBe(failure);

    expect(driver.alive).toBe(true);
    const next = await driver.step(() => {
      driver.ref.advance();
    });
    expect(next.output).toBe("c");
    driver.dispose();
  });

  it("rejects concurrent re-entrant step() calls immediately", async () => {
    const driver = createTestDriver(CounterModel, { initial: 0 });
    const first = driver.step(async () => {
      await expect(driver.step()).rejects.toThrow(/concurrent/i);
      driver.ref.add(1);
    });
    const res = await first;
    expect(res.output).toBe(1);
    driver.dispose();
  });

  it("rejects with AggregateError when two distinct uncaught errors occur in one step()", async () => {
    const err1 = new Error("first uncaught");
    const err2 = new Error("second uncaught");
    const driver = createTestDriver(ExplodingModel, { boom: err1 });
    const other = Behavon.createModel(ExplodingModel, { boom: err2 });

    const caught = await driver.step(() => {
      driver.ref.trigger();
      other.trigger();
    }).catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(AggregateError);
    const { errors } = caught as AggregateError;
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBe(err1);
    expect(errors[1]).toBe(err2);
    driver.dispose();
  });

  it("reports both when the action throws and the scheduled re-evaluation fails", async () => {
    const boom = new Error("scheduled boom");
    const actionError = new Error("action boom");
    const driver = createTestDriver(ExplodingModel, { boom });
    const caught = await driver.step(() => {
      driver.ref.trigger();
      throw actionError;
    }).catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(AggregateError);
    const { errors } = caught as AggregateError;
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBe(actionError);
    expect(errors[1]).toBe(boom);
    expect(driver.alive).toBe(false);
    driver.dispose();
  });

  it("reports both when the action rejects and the scheduled re-evaluation fails", async () => {
    const boom = new Error("scheduled boom");
    const actionError = new Error("action boom");
    const driver = createTestDriver(ExplodingModel, { boom });
    const caught = await driver.step(async () => {
      driver.ref.trigger();
      await drain();
      throw actionError;
    }).catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(AggregateError);
    const { errors } = caught as AggregateError;
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBe(actionError);
    expect(errors[1]).toBe(boom);
    driver.dispose();
  });

  it("keeps a thrown undefined next to a scheduled failure", async () => {
    const boom = new Error("scheduled boom");
    const driver = createTestDriver(ExplodingModel, { boom });
    const caught = await driver.step(() => {
      driver.ref.trigger();
      throw undefined;
    }).catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(AggregateError);
    const { errors } = caught as AggregateError;
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBeUndefined();
    expect(errors[1]).toBe(boom);
    driver.dispose();
  });

  it("rejects once with the same error object from the action and the re-evaluation", async () => {
    const boom = new Error("shared boom");
    const driver = createTestDriver(ExplodingModel, { boom });
    await expect(driver.step(() => {
      driver.ref.trigger();
      throw boom;
    })).rejects.toBe(boom);
    driver.dispose();
  });

  it("rejects with the original error when a transaction commit fails inside the action", async () => {
    const boom = new Error("commit boom");
    const driver = createTestDriver(CommitFailureModel, { boom });
    await expect(driver.step(() => {
      driver.ref.commitFailure();
    })).rejects.toBe(boom);
    expect(driver.alive).toBe(false);
    driver.dispose();
  });
});

describe("behavon/testing: createVirtualClock & drain", () => {
  it("never runs scheduleAt synchronously even for past due time, and fires on advanceBy(0)", async () => {
    const clock = createVirtualClock(100);
    const ran: number[] = [];
    clock.scheduleAt(50, () => ran.push(clock.now()));
    expect(ran).toEqual([]);
    expect(clock.pending).toBe(1);
    expect(clock.nextDue()).toBe(50);

    const fired = await clock.advanceBy(0);
    expect(fired).toBe(1);
    expect(ran).toEqual([100]);
    expect(clock.pending).toBe(0);
    expect(clock.nextDue()).toBeUndefined();
  });

  it("fires in due-time order with insertion tie-breaking and drains between chained Deadlines", async () => {
    const clock = createVirtualClock(0);
    const order: string[] = [];
    clock.scheduleAt(50, () => order.push("b1"));
    clock.scheduleAt(50, () => order.push("b2"));
    clock.scheduleAt(25, () => order.push("a"));
    expect(await clock.advanceTo(50)).toBe(3);
    expect(order).toEqual(["a", "b1", "b2"]);

    const clock2 = createVirtualClock(0);
    const deadline2 = Behavon.createModel(Deadline, { scheduler: clock2 });
    const times: number[] = [];
    const driver = createTestDriver(ChainedDeadlineModel, { deadline: deadline2, times });
    const fired = await clock2.advanceBy(300);
    expect(fired).toBe(3);
    expect(clock2.now()).toBe(300);
    expect(times).toEqual([100, 200, 300]);
    expect(driver.output).toBe(3);
    driver.dispose();
    deadline2.dispose();
  });

  it("delivers all Heartbeat ticks on advanceBy and coalesces to latest on jumpTo + advanceBy(0)", async () => {
    const clock1 = createVirtualClock(0);
    const beat1 = Behavon.createModel(Heartbeat, { intervalMs: 1000, scheduler: clock1 });
    const seq1: number[] = [];
    const driver1 = createTestDriver(HeartbeatObserverModel, { beat: beat1, sequences: seq1 });
    beat1.start();
    await clock1.advanceBy(5000);
    expect(seq1).toEqual([1, 2, 3, 4, 5]);
    driver1.dispose();
    beat1.dispose();

    const clock2 = createVirtualClock(0);
    const beat2 = Behavon.createModel(Heartbeat, { intervalMs: 1000, scheduler: clock2 });
    const seq2: number[] = [];
    const driver2 = createTestDriver(HeartbeatObserverModel, { beat: beat2, sequences: seq2 });
    beat2.start();
    clock2.jumpTo(5000);
    expect(seq2).toEqual([]);
    await clock2.advanceBy(0);
    expect(seq2).toEqual([5]);
    driver2.dispose();
    beat2.dispose();
  });

  it("cancels scheduled jobs and updates pending and nextDue()", async () => {
    const clock = createVirtualClock(0);
    const fired: string[] = [];
    const cancel1 = clock.scheduleAt(100, () => fired.push("first"));
    clock.scheduleAt(200, () => fired.push("second"));
    expect(clock.pending).toBe(2);
    expect(clock.nextDue()).toBe(100);

    cancel1();
    cancel1(); // idempotent
    expect(clock.pending).toBe(1);
    expect(clock.nextDue()).toBe(200);

    expect(await clock.advanceBy(250)).toBe(1);
    expect(fired).toEqual(["second"]);
  });

  it("throws RangeError for non-finite or backwards time arguments", async () => {
    expect(() => createVirtualClock(Number.NaN)).toThrow(RangeError);
    expect(() => createVirtualClock(Number.POSITIVE_INFINITY)).toThrow(RangeError);

    const clock = createVirtualClock(100);
    expect(() => clock.scheduleAt(Number.NaN, () => {})).toThrow(RangeError);
    expect(() => clock.advanceBy(-1)).toThrow(RangeError);
    expect(() => clock.advanceBy(Number.NaN)).toThrow(RangeError);
    expect(() => clock.advanceBy(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    await expect(clock.advanceTo(50)).rejects.toThrow(RangeError);
    await expect(clock.advanceTo(Number.NaN)).rejects.toThrow(RangeError);
    expect(() => clock.jumpTo(50)).toThrow(RangeError);
    expect(() => clock.jumpTo(Number.NaN)).toThrow(RangeError);
  });

  it("resolves drain() even when vi.useFakeTimers() is active", async () => {
    vi.useFakeTimers();
    try {
      let settled = false;
      Promise.resolve().then(() => {
        settled = true;
      });
      await drain();
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
