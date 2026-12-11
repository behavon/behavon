import { execFileSync } from "node:child_process";
import Behavon, { type Model, type ModelInstance, type Signal, type Slot, type SnapshotRootId } from "behavon";
import { runtimeInspector } from "behavon/inspector";
import { describe, expect, it } from "vitest";

async function captureUncaughtFailure(trigger: () => void): Promise<unknown[]> {
  const originalEmit = process.emit;
  const surfaced: unknown[] = [];
  process.emit = ((event: string | symbol, ...args: unknown[]) => {
    if (event !== "uncaughtException") {
      return Reflect.apply(originalEmit, process, [event, ...args]) as boolean;
    }
    surfaced.push(args[0]);
    return true;
  }) as typeof process.emit;
  try {
    trigger();
    await Promise.resolve();
    await Promise.resolve();
  } finally {
    process.emit = originalEmit;
  }
  return surfaced;
}

function AdoptChildModel(child: ModelInstance<unknown, number>): number {
  const [value] = Behavon.useModel(child);
  return value;
}

describe("flush order and side-effect parity (source)", () => {
  it.each([
    ["VF", 6], ["FV", 5], ["VV", 5], ["FF", 2],
  ] as const)("applies batched useState writes in order (%s)", async (order, expected) => {
    const commits: number[] = [];
    let set!: (value: number | ((old: number) => number)) => void;
    const model = Behavon.createModel(() => {
      const [value, update] = Behavon.useState(0);
      Behavon.useEffect(() => {
        set = update;
        commits.push(value);
      }, [value, update]);
      return value;
    }, undefined);
    try {
      const snapshot = commits[0]!;
      for (const kind of order) {
        if (kind === "V") set(snapshot + 5);
        else set((prev) => prev + 1);
      }
      await Promise.resolve();
      expect(commits).toEqual([0, expected]);
    } finally {
      model.dispose();
    }
  });

  for (const via of ["microtask", "promise"] as const) {
    const enqueue = (fn: () => void) => {
      if (via === "promise") void Promise.resolve().then(fn);
      else queueMicrotask(fn);
    };
    for (const managed of [false, true]) {
      for (const write of [false, true]) {
        it(`preserves ${via} read order (managed=${String(managed)}, write=${String(write)})`, async () => {
          const events: Array<number | string> = [];
          let latest = -1;
          let set!: (value: number | ((old: number) => number)) => void;
          const model = Behavon.createModel(() => {
            const [value, update] = Behavon.useState(0);
            const increment = Behavon.useCallback(() => update((n) => n + 1), [update]);
            Behavon.useEffect(() => {
              set = update;
              latest = value;
              events.push(value);
              if (value > 0 && value < 4) {
                if (managed) increment();
                else update((n) => n + 1);
              }
            }, [value, update, increment]);
            return value;
          }, undefined);
          try {
            set(1);
            set((n) => n + 1);
            await new Promise<void>((resolve) =>
              enqueue(() => {
                events.push("external");
                enqueue(() => {
                  events.push(`read ${String(latest)}`);
                  resolve();
                });
                if (write) set(5);
              }),
            );
            const tail = !write ? ["read 4"] : managed ? [5, "read 5"] : ["read 4", 5];
            expect(events).toEqual([0, 2, 3, 4, "external", ...tail]);
          } finally {
            model.dispose();
          }
        });
      }
    }
  }

  it("preserves nested Signal->Slot connection delivery, cleanup->setup Effect order, Snapshot notification, same-value bailout, sync transaction.commit, and post-schedule dispose", async () => {
    const trace: string[] = [];

    const txStates = Behavon.createId({
      count: Behavon.StateType<number>(),
    });

    type SourcePort = {
      send: Signal<[step: number]>;
      commitSync: Signal<[step: number]>;
      snap: SnapshotRootId<number>;
    };
    type TargetPort = {
      receive: Slot<[step: number]>;
      bumpSame: Signal;
    };
    type HostPort = {
      drive: Signal<[step: number]>;
    };

    const sourcePort = Behavon.createPort<SourcePort>({
      send: Behavon.SignalType(),
      commitSync: Behavon.SignalType(),
      snap: Behavon.SnapshotType(),
    });
    const targetPort = Behavon.createPort<TargetPort>({
      receive: Behavon.SlotType(),
      bumpSame: Behavon.SignalType(),
    });
    const hostPort = Behavon.createPort<HostPort>({
      drive: Behavon.SignalType(),
    });

    const Source: Model<undefined, number, SourcePort> = () => {
      const [count, setCount] = Behavon.useLabelState(txStates.count, 0);
      const snapId = Behavon.useExport(sourcePort, "snap");
      const [, publish] = Behavon.useSnapshot(snapId);
      const sendBody = Behavon.useCallback((step: number) => {
        trace.push(`source:signal:${String(step)}`);
        setCount((n) => n + step);
      }, [setCount]);
      Behavon.useSignal(sourcePort, "send", sendBody);
      Behavon.useExport(sourcePort, "send");

      const commitSync = Behavon.useCallback((step: number) => {
        const txId = Behavon.createId();
        Behavon.transaction.start(txId, [txStates.count]);
        Behavon.transaction.run(txId, ({ get, set }) => {
          set(txStates.count, get(txStates.count) + step);
        });
        Behavon.transaction.commit(txId);
        trace.push("source:after-sync-commit");
      }, []);
      Behavon.useSignal(sourcePort, "commitSync", commitSync);
      Behavon.useExport(sourcePort, "commitSync");

      Behavon.useEffect(() => {
        trace.push(`source:setup:${String(count)}`);
        publish(count);
        return () => trace.push(`source:cleanup:${String(count)}`);
      }, [count, publish]);
      return count;
    };

    const Target: Model<undefined, number, TargetPort> = () => {
      const [received, setReceived] = Behavon.useState(0);
      const receiveBody = Behavon.useCallback((step: number) => {
        trace.push(`target:slot:${String(step)}`);
        setReceived((n) => n + step * 10);
      }, [setReceived]);
      Behavon.useSlot(targetPort, "receive", receiveBody);
      const bumpSame = Behavon.useCallback(() => {
        setReceived((n) => n);
      }, [setReceived]);
      Behavon.useSignal(targetPort, "bumpSame", bumpSame);
      Behavon.useExport(targetPort, "bumpSame");
      Behavon.useEffect(() => {
        trace.push(`target:setup:${String(received)}`);
        return () => trace.push(`target:cleanup:${String(received)}`);
      }, [received]);
      return received;
    };

    const source = Behavon.createModel(Source, undefined);
    const target = Behavon.createModel(Target, undefined);
    let targetDisposed = false;
    const readSnap = Behavon.getSnapshot(source.snap);
    const offSnap = Behavon.subscribe(source.snap)(() => {
      trace.push(`snap:notify:${String(readSnap())}`);
    });

    const Host: Model<undefined, undefined, HostPort> = () => {
      const sPort = Behavon.usePort(source);
      const tPort = Behavon.usePort(target);
      Behavon.useConnect(sPort.send, tPort.receive);

      const drive = Behavon.useCallback((step: number) => {
        source.send(step);
      }, []);
      Behavon.useSignal(hostPort, "drive", drive);
      Behavon.useExport(hostPort, "drive");
      return undefined;
    };

    const host = Behavon.createModel(Host, undefined);
    try {
      trace.length = 0;

      // 1. Nested Signal -> connected Slot schedules both Models for one shared flush
      host.drive(2);
      trace.push("after-drive");
      await Promise.resolve();
      expect(trace).toEqual([
        "source:signal:2",
        "target:slot:2",
        "after-drive",
        "source:cleanup:0",
        "source:setup:2",
        "snap:notify:2",
        "target:cleanup:0",
        "target:setup:20",
      ]);

      // 2. Same-value bailout discards without cleanup/setup
      trace.length = 0;
      target.bumpSame();
      await Promise.resolve();
      expect(trace).toEqual([]);

      // 3. Synchronous transaction.commit flushes participating updates before returning
      trace.length = 0;
      source.commitSync(3);
      expect(trace).toEqual([
        "source:cleanup:2",
        "source:setup:5",
        "snap:notify:5",
        "source:after-sync-commit",
      ]);

      // 4. Schedule then dispose before flush: target receives the synchronous slot call (scheduling target),
      // then target.dispose() runs target cleanup once and skips target's scheduled evaluation in the flush
      trace.length = 0;
      source.send(1);
      targetDisposed = true;
      target.dispose();
      await Promise.resolve();
      const postDisposeTrace = trace.slice();
      expect(postDisposeTrace).toEqual([
        "source:signal:1",
        "target:slot:1",
        "target:cleanup:20",
        "source:cleanup:5",
        "source:setup:6",
        "snap:notify:6",
      ]);
    } finally {
      offSnap();
      host.dispose();
      if (!targetDisposed) target.dispose();
      source.dispose();
    }
  });

  it("holds a released observed Model target until the current flush completes and allows adoption afterward", async () => {
    const events: string[] = [];
    const child = Behavon.createModel(() => 7, undefined);
    const fallback = Behavon.createModel(() => 0, undefined);

    type SwitchPort = { release: Signal };
    const switchPort = Behavon.createPort<SwitchPort>({ release: Behavon.SignalType() });

    let tryAdoptDuringFlush = false;
    let adoptErrorMessage = "";

    const ParentA: Model<undefined, number, SwitchPort> = () => {
      const [active, setActive] = Behavon.useState(true);
      const [value] = Behavon.useModel(active ? child : fallback);
      const release = Behavon.useCallback(() => setActive(false), [setActive]);
      Behavon.useSignal(switchPort, "release", release);
      Behavon.useExport(switchPort, "release");
      Behavon.useEffect(() => {
        if (!active && tryAdoptDuringFlush) {
          try {
            const premature = Behavon.createModel(AdoptChildModel, child);
            premature.dispose();
          } catch (err) {
            adoptErrorMessage = err instanceof Error ? err.message : String(err);
          }
        }
        return () => {
          if (active) events.push("parentA:released-cleanup");
        };
      }, [active]);
      return value;
    };

    const parentA = Behavon.createModel(ParentA, undefined);
    let parentB: ModelInstance<ModelInstance<unknown, number>, number> | undefined;
    let adoptedValue = -1;
    function ReaderModel(target: ModelInstance<ModelInstance<unknown, number>, number>): number {
      const [v] = Behavon.useModel(target);
      Behavon.useEffect(() => {
        adoptedValue = v;
      }, [v]);
      return v;
    }

    try {
      tryAdoptDuringFlush = true;
      parentA.release();
      await Promise.resolve();
      expect(events).toEqual(["parentA:released-cleanup"]);
      expect(adoptErrorMessage).toMatch(/released it during this update/);

      // After the flush finishes, heldModelTargets is cleared so a new parent can adopt child
      parentB = Behavon.createModel(AdoptChildModel, child);
      const reader = Behavon.createModel(ReaderModel, parentB);
      reader.dispose();
      expect(adoptedValue).toBe(7);
    } finally {
      parentB?.dispose();
      parentA.dispose();
      fallback.dispose();
      child.dispose();
    }
  });

  it("reports the first Model's evaluation error, re-queues remaining scheduled Models, and accepts subsequent setter updates", async () => {
    const boom = new Error("first model evaluation failed");
    const trace: string[] = [];

    let triggerFail!: () => void;
    let updateHealthy!: (next: number) => void;

    const failing = Behavon.createModel(() => {
      const [bad, setBad] = Behavon.useState(false);
      if (bad) throw boom;
      Behavon.useEffect(() => {
        triggerFail = () => setBad(true);
      }, [setBad]);
      return bad;
    }, undefined);

    const healthy = Behavon.createModel(() => {
      const [count, setCount] = Behavon.useState(0);
      Behavon.useEffect(() => {
        updateHealthy = setCount;
        trace.push(`healthy:${String(count)}`);
      }, [count, setCount]);
      return count;
    }, undefined);

    let failingTerminated = false;
    try {
      trace.length = 0;
      const surfaced = await captureUncaughtFailure(() => {
        triggerFail();
        updateHealthy(10);
      });
      failingTerminated = true;
      expect(surfaced).toEqual([boom]);
      expect(() => Behavon.getInterface(failing)).toThrow(/disposed/);
      expect(trace).toEqual(["healthy:10"]);

      updateHealthy(20);
      await Promise.resolve();
      expect(trace).toEqual(["healthy:10", "healthy:20"]);
    } finally {
      healthy.dispose();
      if (!failingTerminated) failing.dispose();
    }
  });
});

describe("inspector empty-flush events when subscribed after queueFlush", () => {
  it("emits flush-started and flush-completed even for an empty trailing managed-callback flush when a subscriber attached before it ran", async () => {
    const events: string[] = [];
    let set!: (v: number | ((n: number) => number)) => void;

    const model = Behavon.createModel(() => {
      const [value, update] = Behavon.useState(0);
      const bump = Behavon.useCallback(() => update((n) => n + 1), [update]);
      Behavon.useEffect(() => {
        set = update;
        if (value === 1) {
          bump();
        }
      }, [value, update, bump]);
      return value;
    }, undefined);

    let unsubscribe: (() => void) | undefined;
    try {
      set(1);
      queueMicrotask(() => {
        unsubscribe = runtimeInspector.subscribe((event) => {
          if (event.type === "flush-started" || event.type === "flush-completed") {
            events.push(`${event.type}:${"scheduledCount" in event ? String(event.scheduledCount) : "done"}`);
          }
        });
      });

      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(events).toEqual(["flush-started:0", "flush-completed:done"]);
    } finally {
      unsubscribe?.();
      model.dispose();
    }
  });
});

describe("built DEV, QA and PROD flush order parity", () => {
  for (const mode of ["dev", "qa", "prod"] as const) {
    it(`matches source flush order, side-effect order, heldModelTargets release, error recovery, and empty-flush inspection on dist/${mode}`, () => {
      const indexUrl = new URL(`../../dist/${mode}/index.js`, import.meta.url).href;
      const inspectorUrl = new URL(`../../dist/${mode}/inspector.js`, import.meta.url).href;
      const script = `
        const assert = await import("node:assert/strict");
        const { default: B } = await import(${JSON.stringify(indexUrl)});
        const { runtimeInspector } = await import(${JSON.stringify(inspectorUrl)});

        // 1. 4 combinations of managed x write
        for (const managed of [false, true]) {
          for (const write of [false, true]) {
            const events = [];
            let latest = -1;
            let set;
            const model = B.createModel(() => {
              const [value, update] = B.useState(0);
              const increment = B.useCallback(() => update(n => n + 1), [update]);
              B.useEffect(() => {
                set = update;
                latest = value;
                events.push(value);
                if (value > 0 && value < 4) {
                  if (managed) increment();
                  else update(n => n + 1);
                }
              }, [value, update, increment]);
              return value;
            }, undefined);
            set(1);
            set(n => n + 1);
            await new Promise(resolve => queueMicrotask(() => {
              events.push("external");
              queueMicrotask(() => {
                events.push("read " + latest);
                resolve();
              });
              if (write) set(5);
            }));
            const tail = !write ? ["read 4"] : managed ? [5, "read 5"] : ["read 4", 5];
            assert.deepEqual(events, [0, 2, 3, 4, "external", ...tail]);
            model.dispose();
          }
        }

        // 2. Nested Signal->Slot, Effect cleanup->setup, Snapshot notify, sync commit, dispose
        const sTrace = [];
        const txStates = B.createId({ count: B.StateType() });
        const sourcePort = B.createPort({ send: B.SignalType(), commitSync: B.SignalType(), snap: B.SnapshotType() });
        const targetPort = B.createPort({ receive: B.SlotType(), bumpSame: B.SignalType() });
        const hostPort = B.createPort({ drive: B.SignalType() });

        const source = B.createModel(() => {
          const [count, setCount] = B.useLabelState(txStates.count, 0);
          const snapId = B.useExport(sourcePort, "snap");
          const [, publish] = B.useSnapshot(snapId);
          const sendBody = B.useCallback(step => { sTrace.push("source:signal:" + step); setCount(n => n + step); }, [setCount]);
          B.useSignal(sourcePort, "send", sendBody);
          B.useExport(sourcePort, "send");
          const commitSync = B.useCallback(step => {
            const txId = B.createId();
            B.transaction.start(txId, [txStates.count]);
            B.transaction.run(txId, ({ get, set }) => { set(txStates.count, get(txStates.count) + step); });
            B.transaction.commit(txId);
            sTrace.push("source:after-sync-commit");
          }, []);
          B.useSignal(sourcePort, "commitSync", commitSync);
          B.useExport(sourcePort, "commitSync");
          B.useEffect(() => {
            sTrace.push("source:setup:" + count);
            publish(count);
            return () => sTrace.push("source:cleanup:" + count);
          }, [count, publish]);
          return count;
        }, undefined);

        const target = B.createModel(() => {
          const [received, setReceived] = B.useState(0);
          const receiveBody = B.useCallback(step => { sTrace.push("target:slot:" + step); setReceived(n => n + step * 10); }, [setReceived]);
          B.useSlot(targetPort, "receive", receiveBody);
          const bumpSame = B.useCallback(() => setReceived(n => n), [setReceived]);
          B.useSignal(targetPort, "bumpSame", bumpSame);
          B.useExport(targetPort, "bumpSame");
          B.useEffect(() => {
            sTrace.push("target:setup:" + received);
            return () => sTrace.push("target:cleanup:" + received);
          }, [received]);
          return received;
        }, undefined);

        const readSnap = B.getSnapshot(source.snap);
        const offSnap = B.subscribe(source.snap)(() => sTrace.push("snap:notify:" + readSnap()));
        const host = B.createModel(() => {
          const sPort = B.usePort(source);
          const tPort = B.usePort(target);
          B.useConnect(sPort.send, tPort.receive);
          const drive = B.useCallback(step => source.send(step), []);
          B.useSignal(hostPort, "drive", drive);
          B.useExport(hostPort, "drive");
          return undefined;
        }, undefined);

        sTrace.length = 0;
        host.drive(2);
        sTrace.push("after-drive");
        await Promise.resolve();
        assert.deepEqual(sTrace, [
          "source:signal:2", "target:slot:2", "after-drive",
          "source:cleanup:0", "source:setup:2", "snap:notify:2",
          "target:cleanup:0", "target:setup:20",
        ]);
        sTrace.length = 0;
        target.bumpSame();
        await Promise.resolve();
        assert.deepEqual(sTrace, []);
        sTrace.length = 0;
        source.commitSync(3);
        assert.deepEqual(sTrace, [
          "source:cleanup:2", "source:setup:5", "snap:notify:5",
          "source:after-sync-commit",
        ]);
        sTrace.length = 0;
        source.send(1);
        target.dispose();
        await Promise.resolve();
        assert.deepEqual(sTrace.slice(), [
          "source:signal:1", "target:slot:1", "target:cleanup:20",
          "source:cleanup:5", "source:setup:6", "snap:notify:6",
        ]);
        offSnap();
        host.dispose();
        source.dispose();

        // 3. heldModelTargets release
        const child = B.createModel(() => 7, undefined);
        const fallback = B.createModel(() => 0, undefined);
        const switchPort = B.createPort({ release: B.SignalType() });
        let adoptErr = "";
        const parentA = B.createModel(() => {
          const [active, setActive] = B.useState(true);
          const [v] = B.useModel(active ? child : fallback);
          const release = B.useCallback(() => setActive(false), [setActive]);
          B.useSignal(switchPort, "release", release);
          B.useExport(switchPort, "release");
          B.useEffect(() => {
            if (!active) {
              try { B.createModel(c => B.useModel(c)[0], child).dispose(); }
              catch (e) { adoptErr = e.message; }
            }
          }, [active]);
          return v;
        }, undefined);
        parentA.release();
        await Promise.resolve();
        assert.match(adoptErr, /released it during this update/);
        const parentB = B.createModel(c => B.useModel(c)[0], child);
        parentB.dispose();
        parentA.dispose();
        fallback.dispose();
        child.dispose();

        // 4. First model failure + remaining scheduled model + subsequent setter
        const boom = new Error("built failure");
        const trace = [];
        let triggerFail, updateHealthy;
        const failing = B.createModel(() => {
          const [bad, setBad] = B.useState(false);
          if (bad) throw boom;
          B.useEffect(() => { triggerFail = () => setBad(true); }, [setBad]);
          return bad;
        }, undefined);
        const healthy = B.createModel(() => {
          const [count, setCount] = B.useState(0);
          B.useEffect(() => { updateHealthy = setCount; trace.push("healthy:" + count); }, [count, setCount]);
          return count;
        }, undefined);

        trace.length = 0;
        const surfaced = [];
        const origEmit = process.emit;
        process.emit = function(ev, ...args) {
          if (ev === "uncaughtException") { surfaced.push(args[0]); return true; }
          return Reflect.apply(origEmit, process, [ev, ...args]);
        };
        try {
          triggerFail();
          updateHealthy(10);
          await Promise.resolve();
          await Promise.resolve();
        } finally {
          process.emit = origEmit;
        }
        assert.equal(surfaced.length, 1);
        assert.equal(surfaced[0], boom);
        assert.deepEqual(trace, ["healthy:10"]);
        updateHealthy(20);
        await Promise.resolve();
        assert.deepEqual(trace, ["healthy:10", "healthy:20"]);
        healthy.dispose();

        // 5. Empty trailing flush inspection events (dev and QA emit, prod strips)
        const flushEvents = [];
        let set2;
        const m2 = B.createModel(() => {
          const [value, update] = B.useState(0);
          const bump = B.useCallback(() => update(n => n + 1), [update]);
          B.useEffect(() => {
            set2 = update;
            if (value === 1) bump();
          }, [value, update, bump]);
          return value;
        }, undefined);
        let unsub;
        set2(1);
        queueMicrotask(() => {
          unsub = runtimeInspector.subscribe(ev => {
            if (ev.type === "flush-started" || ev.type === "flush-completed") {
              flushEvents.push(ev.type + ":" + ("scheduledCount" in ev ? ev.scheduledCount : "done"));
            }
          });
        });
        await new Promise(r => setTimeout(r, 0));
        unsub?.();
        m2.dispose();
        if (${JSON.stringify(mode)} !== "prod") {
          assert.deepEqual(flushEvents, ["flush-started:0", "flush-completed:done"]);
        } else {
          assert.deepEqual(flushEvents, []);
        }
        console.log("OK:" + ${JSON.stringify(mode)});
      `;

      const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        encoding: "utf8",
      }).trim();
      expect(out).toBe(`OK:${mode}`);
    });
  }
});

describe("microtasks queued inside a managed callback", () => {
  function setup() {
    const order: string[] = [];
    let run!: () => void;
    let bump!: () => void;
    const model = Behavon.createModel(function Counter() {
      const [count, setCount] = Behavon.useState(0);
      const callback = Behavon.useCallback(() => {
        queueMicrotask(() => order.push("inner"));
        setCount(n => n + 10);
      }, [setCount]);
      Behavon.useEffect(() => {
        run = callback;
        bump = () => setCount(n => n + 1);
      }, [callback, setCount]);
      Behavon.useEffect(() => { if (count) order.push("eval"); }, [count]);
      return count;
    }, undefined);
    const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
    return { order, model, settle, run: () => run(), bump: () => bump() };
  }

  it("runs the evaluation before a microtask queued inside a managed callback when a flush was already scheduled", async () => {
    const counter = setup();
    try {
      counter.bump();
      counter.run();
      await counter.settle();
      expect(counter.order).toEqual(["eval", "inner"]);
    } finally {
      counter.model.dispose();
    }
  });

  it("runs a microtask queued inside a managed callback before the evaluation when nothing was scheduled", async () => {
    const counter = setup();
    try {
      counter.run();
      await counter.settle();
      expect(counter.order).toEqual(["inner", "eval"]);
    } finally {
      counter.model.dispose();
    }
  });
});
