import { describe, expect, it, vi } from "vitest";
import Behavon, {
  bag,
  createMachine,
  down,
  futureDiagnostics,
  metaAddRule,
  metaSeq,
  metaStep,
  q,
  rl,
  term,
  up,
  v,
  type MachineRef,
  type Model,
  type ModelInstance,
  type Signal,
  type Slot,
} from "../../src/index.js";
import {
  connectInspectionBridge,
  createBridgePqcClientHandshake,
  createBridgePqcServerHandshake,
  createInspectionCollector,
  createOfflineInspectionCollector,
  executeInspectionQuery,
  inspectionBridgeHandshakeTimeoutMs,
  runtimeInspector,
  type DevToolsPeerSocketLike,
  type ExportedInspectionSession,
  type InspectionBridgeSocket,
} from "../../src/inspector.js";
import { pairWithPeerInternal, createPeerSecretInternal } from "../../src/internal/devtools-peer-pairing.js";
import { parseRule } from "../../src/internal/machine/rules.js";
import { inspectMachineCandidates } from "../../src/internal/machine/transition.js";

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

describe("Backlog regressions: Core, Machine, Transactions, ArrayState, and Inspector", () => {
  it("BUG-099: manual disconnect() stays disconnected on identical endpoints, reconnects on retarget, and active retarget emits connection-changed", async () => {
    interface SrcPort {
      readonly fire: Signal<[number]>;
    }
    interface DstPort {
      readonly onValue: Slot<[number]>;
    }
    const srcPort = Behavon.createPort<SrcPort>({ fire: Behavon.SignalType() });
    const dstPort = Behavon.createPort<DstPort>({ onValue: Behavon.SlotType() });

    const Source: Model<undefined, undefined, SrcPort> = () => {
      const fireBody = Behavon.useCallback((_n: number) => undefined, []);
      Behavon.useSignal(srcPort, "fire", fireBody);
      Behavon.useExport(srcPort, "fire");
      return undefined;
    };

    const makeDest = (bucket: number[]): Model<undefined, undefined, DstPort> => () => {
      const onValue = Behavon.useCallback((n: number) => {
        bucket.push(n);
      }, []);
      Behavon.useSlot(dstPort, "onValue", onValue);
      return undefined;
    };

    const hitsA: number[] = [];
    const hitsB: number[] = [];
    const src = Behavon.createModel(Source, undefined);
    const dstA = Behavon.createModel(makeDest(hitsA), undefined);
    const dstB = Behavon.createModel(makeDest(hitsB), undefined);

    interface WirePort {
      readonly cut: Signal;
      readonly bumpSame: Signal;
      readonly switchTarget: Signal<["A" | "B"]>;
    }
    const wirePort = Behavon.createPort<WirePort>({
      cut: Behavon.SignalType(),
      bumpSame: Behavon.SignalType(),
      switchTarget: Behavon.SignalType(),
    });

    const Wire: Model<undefined, number, WirePort> = () => {
      const [targetKey, setTargetKey] = Behavon.useState<"A" | "B">("A");
      const [tick, setTick] = Behavon.useState(0);
      const s = Behavon.usePort(src);
      const a = Behavon.usePort(dstA);
      const b = Behavon.usePort(dstB);
      const disconnect = Behavon.useConnect(s.fire, targetKey === "A" ? a.onValue : b.onValue);

      const cut = Behavon.useCallback(() => disconnect(), [disconnect]);
      const bumpSame = Behavon.useCallback(() => setTick((n) => n + 1), [setTick]);
      const switchTarget = Behavon.useCallback((next: "A" | "B") => setTargetKey(next), [setTargetKey]);

      Behavon.useSignal(wirePort, "cut", cut);
      Behavon.useSignal(wirePort, "bumpSame", bumpSame);
      Behavon.useSignal(wirePort, "switchTarget", switchTarget);
      Behavon.useExport(wirePort, "cut");
      Behavon.useExport(wirePort, "bumpSame");
      Behavon.useExport(wirePort, "switchTarget");
      return tick;
    };

    const collector = createInspectionCollector();
    const wire = Behavon.createModel(Wire, undefined);
    try {
      src.fire(1);
      expect(hitsA).toEqual([1]);

      // Manual disconnect + re-evaluation with identical endpoints must stay disconnected
      wire.cut();
      src.fire(2);
      expect(hitsA).toEqual([1]);
      wire.bumpSame();
      await settle();
      src.fire(3);
      expect(hitsA).toEqual([1]);

      // Retargeting after manual disconnect must connect to dstB
      wire.switchTarget("B");
      await settle();
      src.fire(4);
      expect(hitsB).toEqual([4]);

      // Active retargeting back to dstA must emit disconnected + connected connection-changed events
      const beforeCount = collector.getEvents().filter((e) => e.type === "connection-changed").length;
      wire.switchTarget("A");
      await settle();
      src.fire(5);
      expect(hitsA).toEqual([1, 5]);
      expect(hitsB).toEqual([4]);
      const changes = collector
        .getEvents()
        .filter((e) => e.type === "connection-changed")
        .slice(beforeCount)
        .map((e) => (e.type === "connection-changed" ? e.change : ""));
      expect(changes).toEqual(["disconnected", "connected"]);
    } finally {
      wire.dispose();
      dstB.dispose();
      dstA.dispose();
      src.dispose();
      collector.disconnect();
    }
  });

  it("BUG-100: isolates throwing useFuture diagnostic listeners and routes async cleanup errors through reportError", async () => {
    const reported: unknown[] = [];
    const origReportError = globalThis.reportError;
    globalThis.reportError = (err: unknown) => {
      reported.push(err);
    };

    let rejectLate!: (reason: unknown) => void;
    const latePromise = new Promise<number>((_resolve, reject) => {
      rejectLate = reject;
    });

    interface FutPort {
      readonly startRun: Signal;
      readonly abortRun: Signal;
    }
    const futPort = Behavon.createPort<FutPort>({
      startRun: Behavon.SignalType(),
      abortRun: Behavon.SignalType(),
    });
    const thirdListener = vi.fn();

    const u1 = futureDiagnostics.subscribe(() => {
      throw new Error("listener-1-boom");
    });
    const u2 = futureDiagnostics.subscribe(() => {
      throw new Error("listener-2-boom");
    });
    const u3 = futureDiagnostics.subscribe(thirdListener);

    const resType = Behavon.createResource({
      open: () => ({ value: "ok" }),
      close: () => undefined,
      abort: async () => {
        throw new Error("resource-abort-boom");
      },
    });

    const Runner: Model<undefined, string, FutPort> = () => {
      const fut = Behavon.useFuture(() => latePromise, { concurrency: "serial" });
      const [, resCtrl] = Behavon.useResource(resType, undefined);

      Behavon.useEffect(() => {
        resCtrl.open();
      }, [resCtrl]);

      const startRun = Behavon.useCallback(() => {
        void fut.start(undefined).catch(() => undefined);
      }, [fut]);
      const abortRun = Behavon.useCallback(() => {
        fut.abort("cancel-early");
      }, [fut]);
      Behavon.useSignal(futPort, "startRun", startRun);
      Behavon.useSignal(futPort, "abortRun", abortRun);
      Behavon.useExport(futPort, "startRun");
      Behavon.useExport(futPort, "abortRun");
      return fut.snapshot().status;
    };

    const instance = Behavon.createModel(Runner, undefined);
    let disposed = false;
    try {
      await settle();
      instance.startRun();
      await settle();
      instance.abortRun();
      await settle();
      // Late rejection after cancellation triggers emitFutureDiagnostic across all 3 subscribers
      rejectLate(new Error("late-future-boom"));
      await settle();

      expect(thirdListener).toHaveBeenCalledTimes(1);
      expect(reported.map((e) => (e instanceof Error ? e.message : String(e)))).toEqual(
        expect.arrayContaining(["listener-1-boom", "listener-2-boom"]),
      );

      disposed = true;
      instance.dispose();
      await settle();
      expect(reported.map((e) => (e instanceof Error ? e.message : String(e)))).toContain("resource-abort-boom");
    } finally {
      u1();
      u2();
      u3();
      globalThis.reportError = origReportError;
      if (!disposed) instance.dispose();
    }
  });

  it("BUG-103: blocks forged reserved machine operators in down() and prevents __proto__ prototype mutation", () => {
    // Valid reflection roundtrip including meta operators still succeeds
    const validRule = rl(
      "r1",
      bag(v("X"), q(term("a"))),
      metaSeq(metaStep("sub"), metaAddRule("sub", q(rl("r2", "a", "b")))),
    );
    expect(down(up(validRule))).toEqual(validRule);

    // Forged Compound("__bag__") and Compound("__quote__") are rejected
    expect(() => down(term("Compound", "__bag__", term("Args", up("a"))))).toThrow();
    expect(() => down(term("Compound", "__quote__", term("Args")))).toThrow();
    // Malformed meta arity is rejected
    expect(() => down(term("Compound", "__meta-step__", term("Args")))).toThrow();

    // Variable named "__proto__" defines own property without mutating prototype
    const protoRule = parseRule(rl("proto-rule", v("__proto__"), "done"));
    const inspection = inspectMachineCandidates(term("payload", 1), [protoRule]);
    expect(inspection.candidates.length).toBeGreaterThanOrEqual(1);
    const bindings = inspection.candidates[0]!.bindings;
    expect(Object.getPrototypeOf(bindings)).toBe(Object.prototype);
    expect(Object.hasOwn(bindings, "__proto__")).toBe(true);
    expect(bindings["__proto__"]).toEqual(term("payload", 1));

    // useMachine modules with "__proto__" key do not mutate prototypes
    const subDef = createMachine({
      initial: () => "start",
      rules: [rl("go", "start", "end")],
    });
    const hostDef = createMachine({
      initial: () => "idle",
      rules: [rl("drive", "idle", metaStep("__proto__"))],
    });
    const HostModel = () => {
      const [subMeta, subCtrl] = Behavon.useMachine(subDef, undefined);
      const modules = Behavon.useMemo(() => {
        const m: Record<string, MachineRef> = {};
        Object.defineProperty(m, "__proto__", {
          value: [subCtrl.get, subCtrl] as const,
          enumerable: true,
          configurable: true,
        });
        return m;
      }, [subCtrl]);
      const [hostMeta, hostCtrl] = Behavon.useMachine(hostDef, undefined, { modules });
      Behavon.useEffect(() => {
        hostCtrl.step();
      }, [hostCtrl]);
      return { subMeta, hostMeta };
    };
    const host = Behavon.createModel(HostModel, undefined);
    try {
      expect(host).toBeDefined();
    } finally {
      host.dispose();
    }
  });

  it("BUG-104 & BUG-105: paginates 5M Float32Array / DataView / subarray in O(limit) and masks depth-1 live properties & getter errors", async () => {
    const backing = new Float32Array(5_000_000);
    backing[0] = 999;
    backing[10] = 12.5;
    backing[11] = 25;
    const sub = backing.subarray(10, 14);
    const dv = new DataView(backing.buffer, 40, 16);

    const secretTarget = Object.create({ protoSecret: true });
    secretTarget.apiKey = "top-secret";
    secretTarget.nested = { apiKey: "nested-secret", ok: 1 };
    Object.defineProperty(secretTarget, "boomGetter", {
      enumerable: true,
      get() {
        throw new Error("leaked-token-xyz");
      },
    });

    let maskCallsForRoot = 0;
    const collector = createInspectionCollector({
      captureValues: {
        mask: (key, val) => {
          if (val === secretTarget) maskCallsForRoot += 1;
          if (key === "apiKey") return "[REDACTED]";
          if (val instanceof Error && val.message.includes("leaked-token")) {
            return new Error("[REDACTED_ERR]");
          }
          if (val !== null && typeof val === "object" && Object.hasOwn(val, "protoSecret")) {
            return "[MASKED_PROTO]";
          }
          return val;
        },
      },
    });

    const Holder = () => ({ backing, sub, dv, secretTarget });
    const instance = Behavon.createModel(Holder, undefined);
    try {
      await settle();
      const modelId = runtimeInspector.getModelId(instance)!;
      const detail = executeInspectionQuery(collector, "inspectModel", { modelId }) as {
        model: { objectIds: Record<string, number> };
      };
      const backingId = detail.model.objectIds["output.backing"]!;
      const subId = detail.model.objectIds["output.sub"]!;
      const dvId = detail.model.objectIds["output.dv"]!;
      const secretId = detail.model.objectIds["output.secretTarget"]!;

      const t0 = performance.now();
      const backingPage = executeInspectionQuery(collector, "inspectObject", {
        objectId: backingId,
        offset: 10,
        limit: 2,
      }) as { found: boolean; kind: string; totalCount: number; hasMore: boolean; entries: Array<{ key: string; value: number }> };
      expect(performance.now() - t0).toBeLessThan(200);
      expect(backingPage.found).toBe(true);
      expect(backingPage.kind).toBe("Float32Array");
      expect(backingPage.totalCount).toBe(5_000_000);
      expect(backingPage.hasMore).toBe(true);
      expect(backingPage.entries.map((e) => [e.key, e.value])).toEqual([
        ["10", 12.5],
        ["11", 25],
      ]);

      // Subarray never exposes backing[0] outside view bounds
      const subPage = executeInspectionQuery(collector, "inspectObject", {
        objectId: subId,
        offset: 0,
        limit: 10,
      }) as { totalCount: number; entries: Array<{ key: string; value: number }> };
      expect(subPage.totalCount).toBe(4);
      expect(subPage.entries[0]).toMatchObject({ key: "0", value: 12.5 });

      const dvPage = executeInspectionQuery(collector, "inspectObject", {
        objectId: dvId,
      }) as { kind: string; entries: Array<{ key: string; value: number }> };
      expect(dvPage.kind).toBe("DataView");
      expect(dvPage.entries.map((e) => [e.key, e.value])).toEqual([
        ["byteLength", 16],
        ["byteOffset", 40],
      ]);

      const maskBeforeLive = maskCallsForRoot;
      const liveSecret = executeInspectionQuery(collector, "inspectObject", {
        objectId: secretId,
        includePrototype: true,
        evaluateGetterKey: "boomGetter",
      }) as {
        entries: Array<{ key: string; value?: unknown; valueObjectId?: number }>;
        prototype?: { tag: string; objectId?: number };
        getterEvaluation?: { ok: boolean; error?: { message?: string } };
      };
      // Root object itself was NOT re-masked during inspectLiveObject (BUG-089 preserved)
      expect(maskCallsForRoot).toBe(maskBeforeLive);
      // Depth-1 nested property inside entry was masked (BUG-105)
      const nestedEntry = liveSecret.entries.find((e) => e.key === "nested");
      expect(nestedEntry?.value).toEqual({ apiKey: "[REDACTED]", ok: 1 });
      // Thrown getter error was masked (BUG-105)
      expect(liveSecret.getterEvaluation?.ok).toBe(false);
      expect(liveSecret.getterEvaluation?.error?.message).toBe("[REDACTED_ERR]");
      // Masked prototype does not expose objectId (BUG-105)
      expect(liveSecret.prototype?.objectId).toBeUndefined();
      expect(liveSecret.prototype?.tag).toBe("[object Masked]");
    } finally {
      instance.dispose();
      collector.disconnect();
    }
  });

  it("BUG-106: reconnects when a PQC handshake times out with close code 1008, while still stopping on auth failure 1008", async () => {
    vi.useFakeTimers();
    try {
      const created: Array<{
        readyState: number;
        close: (code?: number, reason?: string) => void;
        emitClose: (code: number, reason: string) => void;
      }> = [];
      const makeSocket = (): InspectionBridgeSocket => {
        const listeners = new Map<string, Set<(ev: { data?: unknown; code?: number; reason?: string }) => void>>();
        const sock = {
          readyState: 1,
          send: () => undefined,
          close(code?: number, reason?: string) {
            if (sock.readyState === 3) return;
            sock.readyState = 3;
            for (const fn of [...(listeners.get("close") ?? [])]) fn({ code, reason });
          },
          emitClose(code: number, reason: string) {
            sock.readyState = 3;
            for (const fn of [...(listeners.get("close") ?? [])]) fn({ code, reason });
          },
          addEventListener(type: string, fn: (ev: { data?: unknown }) => void) {
            let s = listeners.get(type);
            if (!s) {
              s = new Set();
              listeners.set(type, s);
            }
            s.add(fn);
          },
          removeEventListener(type: string, fn: (ev: { data?: unknown }) => void) {
            listeners.get(type)?.delete(fn);
          },
        };
        created.push(sock);
        return sock as unknown as InspectionBridgeSocket;
      };

      const bridge = connectInspectionBridge({
        mcpHostUrl: "ws://127.0.0.1:19228/?token=timeout-reconnect-token",
        uiHostUrl: undefined,
        reconnect: true,
        reconnectIntervalMs: 250,
        createSocket: (url) => {
          if (!url.includes("19228")) throw new Error("skip ui");
          return makeSocket();
        },
      });
      try {
        expect(created).toHaveLength(1);
        // Advance past handshake timeout -> client closes with 1008 "PQC handshake timed out" and MUST reconnect
        vi.advanceTimersByTime(inspectionBridgeHandshakeTimeoutMs + 300);
        expect(created).toHaveLength(2);

        // Server-side 1008 authentication failure (non-timeout) MUST stop reconnecting
        created[1]!.emitClose(1008, "PQC handshake authentication failed");
        vi.advanceTimersByTime(2000);
        expect(created).toHaveLength(2);
      } finally {
        bridge.close();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("BUG-108 & REVIEW-101: enforces constructor bounds, prunes evicted recordingIntervals, seeds open useResource in long-term stats, and rejects inverted offline intervals", async () => {
    expect(() => createInspectionCollector({ maxEvents: 100_001 })).toThrow(RangeError);
    expect(() => createInspectionCollector({ captureValues: { maxDepth: 0 } })).toThrow(RangeError);
    expect(() => createInspectionCollector({ captureValues: { maxDepth: 33 } })).toThrow(RangeError);

    // Offline collector rejects inverted [interval, firstSeq, lastSeq, ...] where firstSeq > lastSeq
    const badExport: ExportedInspectionSession = {
      schemaVersion: 2,
      runtimeId: "rt-bad",
      exportedAt: 100,
      models: [],
      relations: [],
      events: [],
      drops: [],
      recordingIntervals: [[1, 10, 5, 0, 10]],
    };
    expect(() => createOfflineInspectionCollector(badExport)).toThrow(/Invalid recording intervals/);

    // Recording interval eviction when all events of earlier intervals are evicted
    const ring = createInspectionCollector({ autoConnect: false, maxEvents: 3 });
    try {
      for (let intervalIdx = 0; intervalIdx < 4; intervalIdx += 1) {
        ring.connect();
        const m = Behavon.createModel(() => intervalIdx, undefined);
        m.dispose();
        ring.disconnect();
      }
      const intervals = ring.getRecordingIntervals?.() ?? [];
      const events = ring.getEvents();
      expect(events.length).toBeLessThanOrEqual(3);
      for (const row of intervals) {
        expect(row[2]).toBeGreaterThanOrEqual(events[0]!.sequence);
      }
    } finally {
      ring.disconnect();
    }

    // Long-term stats seeds already-open useResource so closing does not underflow netDelta
    const resDef = Behavon.createResource({
      open: () => ({ value: "ready" }),
      close: () => undefined,
      abort: () => undefined,
    });
    interface ResPort {
      readonly closeNow: Signal;
    }
    const resPort = Behavon.createPort<ResPort>({ closeNow: Behavon.SignalType() });
    const ResHolder: Model<undefined, string, ResPort> = () => {
      const [snap, ctrl] = Behavon.useResource(resDef, undefined);
      Behavon.useEffect(() => {
        ctrl.open();
      }, [ctrl]);
      const closeNow = Behavon.useCallback(() => {
        ctrl.close();
      }, [ctrl]);
      Behavon.useSignal(resPort, "closeNow", closeNow);
      Behavon.useExport(resPort, "closeNow");
      return snap.phase;
    };
    const holder = Behavon.createModel(ResHolder, undefined);
    const ltCollector = createInspectionCollector();
    try {
      await settle();
      ltCollector.startLongTermStats();
      holder.closeNow();
      await settle();
      const report = ltCollector.getLongTermStats();
      expect(report.resourceTrendSummary?.baseline.openResources).toBe(1);
      expect(report.resourceTrendSummary?.current.openResources).toBe(0);
      expect(report.resourceTrendSummary?.netDelta.openResources).toBe(-1);
    } finally {
      ltCollector.disconnect();
      holder.dispose();
    }
  });

  it("REVIEW-091: rejects wrong-length mlKemPublicKey in processServerInit and rejects short peerToken in pair-offer", async () => {
    const serverHs = createBridgePqcServerHandshake("valid-bridge-token-123");
    const clientHs = createBridgePqcClientHandshake("valid-bridge-token-123");
    const truncatedPk = Buffer.alloc(32).toString("base64url");
    await expect(
      clientHs.processServerInit({
        ...serverHs.serverInit,
        mlKemPublicKey: truncatedPk,
      }),
    ).rejects.toThrow(/Invalid PQC server init field lengths/i);
    serverHs.destroy();

    const secret = createPeerSecretInternal();
    const pairServerHs = createBridgePqcServerHandshake(secret);
    const badOfferResult = pairWithPeerInternal(
      {
        async listen() {
          throw new Error("unused");
        },
        connect(options) {
          const msgHandlers: Array<(text: string) => void> = [];
          const closeHandlers: Array<() => void> = [];
          const fakeSocket: DevToolsPeerSocketLike = {
            readyState: 1,
            onMessage(handler) {
              msgHandlers.push(handler);
            },
            onClose(handler) {
              closeHandlers.push(handler);
            },
            onError() {
              // Unused.
            },
            send(raw: string) {
              const parsed = JSON.parse(raw) as { kind?: string };
              if (parsed.kind === "pqc-client-finish") {
                void pairServerHs
                  .processClientFinish(parsed as Parameters<typeof pairServerHs.processClientFinish>[0])
                  .then(({ serverFinish, channel }) => {
                    for (const h of msgHandlers) h(JSON.stringify(serverFinish));
                    const badOffer = channel.encrypt(
                      JSON.stringify({
                        protocol: "behavon-devtools-peer-pair/v1",
                        kind: "pair-offer",
                        peerToken: "short",
                      }),
                    );
                    for (const h of msgHandlers) h(JSON.stringify(badOffer));
                    channel.destroy();
                  });
              }
            },
            close() {
              for (const h of closeHandlers) h();
              options.onClose();
            },
          };
          queueMicrotask(() => {
            options.onOpen(fakeSocket);
            for (const h of msgHandlers) h(JSON.stringify(pairServerHs.serverInit));
          });
          return {
            close() {
              fakeSocket.close();
            },
          };
        },
      },
      `behavon-peer-pair:?url=${encodeURIComponent("ws://127.0.0.1:9230/peer")}&secret=${secret}&exp=${Date.now() + 60_000}`,
      2000,
    );
    await expect(badOfferResult).rejects.toThrow(/at least 8 characters/i);
  });

  it("REVIEW-093, REVIEW-097 & REVIEW-098: O(1) incremental TransactionAccess with nested rollback safety, closed-tx guard, constructManaged owner binding, ArrayState high-word unmark pruning, and bare StateType() createId guard", async () => {
    // REVIEW-098: bare StateType() at root throws actionable createId error
    expect(() =>
      Behavon.createId(Behavon.StateType<number>() as unknown as ReturnType<typeof Behavon.SnapshotType<number>>),
    ).toThrow(/StateType\(\)/);

    const ids = Behavon.createId({
      count: Behavon.StateType<number>(),
    });

    interface TxPort {
      readonly runMany: Signal<[number]>;
      readonly runNestedRollback: Signal;
      readonly runPrematureCommit: Signal;
    }
    const txPort = Behavon.createPort<TxPort>({
      runMany: Behavon.SignalType(),
      runNestedRollback: Behavon.SignalType(),
      runPrematureCommit: Behavon.SignalType(),
    });

    let updaterRuns = 0;
    let prematureUpdaterCalled = false;

    const TxOwner: Model<undefined, number, TxPort> = () => {
      const [count] = Behavon.useLabelState(ids.count, 0);

      const runMany = Behavon.useCallback((steps: number) => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [ids.count]);
        const finalVal = Behavon.transaction.run(tx, ({ get, set }) => {
          for (let i = 0; i < steps; i += 1) {
            set(ids.count, (prev) => {
              updaterRuns += 1;
              return prev + 1;
            });
          }
          return get(ids.count);
        });
        expect(finalVal).toBe(steps);
        Behavon.transaction.commit(tx);
      }, []);

      const runNestedRollback = Behavon.useCallback(() => {
        const outer = Behavon.createId();
        Behavon.transaction.start(outer, [ids.count]);
        Behavon.transaction.run(outer, (outerAccess) => {
          outerAccess.set(ids.count, (p) => p + 10);
          expect(outerAccess.get(ids.count)).toBe(2010);

          const inner = Behavon.createId();
          Behavon.transaction.start(inner, [ids.count]);
          Behavon.transaction.run(inner, (innerAccess) => {
            innerAccess.set(ids.count, (p) => p + 999);
            expect(innerAccess.get(ids.count)).toBe(3009);
          });
          Behavon.transaction.rollback(inner);
          // Outer cache must be invalidated on inner rollback and reflect 2010, not 3009!
          expect(outerAccess.get(ids.count)).toBe(2010);
        });
        Behavon.transaction.commit(outer);
      }, []);

      const runPrematureCommit = Behavon.useCallback(() => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [ids.count]);
        Behavon.transaction.run(tx, (access) => {
          Behavon.transaction.commit(tx);
          expect(() =>
            access.set(ids.count, (p) => {
              prematureUpdaterCalled = true;
              return p + 1;
            }),
          ).toThrow(/Behavon transaction set can be used only while its run body executes/);
        });
      }, []);

      Behavon.useSignal(txPort, "runMany", runMany);
      Behavon.useSignal(txPort, "runNestedRollback", runNestedRollback);
      Behavon.useSignal(txPort, "runPrematureCommit", runPrematureCommit);
      Behavon.useExport(txPort, "runMany");
      Behavon.useExport(txPort, "runNestedRollback");
      Behavon.useExport(txPort, "runPrematureCommit");
      return count;
    };

    // REVIEW-097: constructManaged (`new Ctor()`) binds currentManagedOwner to the callback's owner Model
    type BoxCtor = new () => { readonly ok: boolean };
    let exportedCtor: BoxCtor | undefined;
    const ChildWithCtor: Model<undefined, { readonly ctor: BoxCtor }> = () => {
      const ctor = Behavon.useCallback(
        function ManagedBox(this: { ok?: boolean }) {
          const tx = Behavon.createId();
          Behavon.transaction.start(tx, []);
          Behavon.transaction.commit(tx);
          this.ok = true;
        } as unknown as BoxCtor,
        [],
      );
      Behavon.useEffect(() => {
        exportedCtor = ctor;
      }, [ctor]);
      return { ctor };
    };
    const childModel = Behavon.createModel(ChildWithCtor, undefined);
    interface CtorPort {
      readonly invokeNew: Signal;
    }
    const ctorPort = Behavon.createPort<CtorPort>({ invokeNew: Behavon.SignalType() });
    let constructedOk = false;
    const CallerModel: Model<ModelInstance<undefined, { readonly ctor: BoxCtor }>, boolean, CtorPort> = (
      childRef,
    ) => {
      const [out] = Behavon.useModel(childRef);
      const invokeNew = Behavon.useCallback(() => {
        const box = new out.ctor();
        constructedOk = box.ok;
      }, [out.ctor]);
      Behavon.useSignal(ctorPort, "invokeNew", invokeNew);
      Behavon.useExport(ctorPort, "invokeNew");
      return constructedOk;
    };

    // REVIEW-093: ArrayState unsafe dirty.unmark clears high bitmap words (indices >= 32) so unmarked high-index writes do not commit Effects
    interface ArrPort {
      readonly markAndUnmarkHigh: Signal;
    }
    const arrPort = Behavon.createPort<ArrPort>({ markAndUnmarkHigh: Behavon.SignalType() });
    let dirtyEffectCommits = 0;
    const HighArrayModel: Model<undefined, number, ArrPort> = () => {
      const [arr, setAt, dirty] = Behavon.useArrayState(() => Array.from({ length: 4 }, () => new Int32Array(128)));
      Behavon.useEffect(() => {
        dirtyEffectCommits += 1;
      }, [dirty]);
      const markAndUnmarkHigh = Behavon.useCallback(() => {
        setAt.unsafe(({ array, dirty: d }) => {
          d.mark(2, 64);
          d.unmark(2, 64);
          expect(d.isEmpty).toBe(true);
          expect(d.has(2)).toBe(false);
          expect(d.has(2, 64)).toBe(false);
          expect(d.indices()).toEqual([]);
          return { array, dirty: d };
        });
      }, [setAt]);
      Behavon.useSignal(arrPort, "markAndUnmarkHigh", markAndUnmarkHigh);
      Behavon.useExport(arrPort, "markAndUnmarkHigh");
      return arr[0]![0]!;
    };

    const txOwner = Behavon.createModel(TxOwner, undefined);
    const caller = Behavon.createModel(CallerModel, childModel);
    const arrInstance = Behavon.createModel(HighArrayModel, undefined);
    try {
      await settle();
      txOwner.runMany(2000);
      await settle();
      // O(N) incremental evaluation: each of 2000 updaters ran once during run() and did NOT re-run O(N^2) times!
      expect(updaterRuns).toBeLessThanOrEqual(4000);

      txOwner.runNestedRollback();
      await settle();

      txOwner.runPrematureCommit();
      expect(prematureUpdaterCalled).toBe(false);

      caller.invokeNew();
      expect(constructedOk).toBe(true);
      // Even outside any Signal body (currentManagedOwner === undefined), `new exportedCtor()` binds ChildWithCtor!
      expect(exportedCtor).toBeDefined();
      expect(new exportedCtor!().ok).toBe(true);

      const commitsBefore = dirtyEffectCommits;
      arrInstance.markAndUnmarkHigh();
      await settle();
      expect(dirtyEffectCommits).toBe(commitsBefore);
    } finally {
      arrInstance.dispose();
      caller.dispose();
      childModel.dispose();
      txOwner.dispose();
    }
  });

  it("REVIEW-094: compacts excessive pre-buffer drop ranges while preserving total droppedEventCount", () => {
    let pass = false;
    const collector = createInspectionCollector({
      maxEvents: 10,
      filter: () => {
        pass = !pass;
        return pass;
      },
    });
    try {
      for (let i = 0; i < 6000; i += 1) {
        const m = Behavon.createModel(() => i, undefined);
        m.dispose();
      }
      const drops = collector.getDrops();
      expect(drops.length).toBeLessThanOrEqual(2100);
      const summary = collector.getDiagnosticsSummary();
      expect(summary.droppedEventCount).toBeGreaterThan(5000);
    } finally {
      collector.disconnect();
    }
  });
});
