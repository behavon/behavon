import { expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import Behavon, { type Model, type Signal, type Slot } from "behavon";
import { createInspectionCollector, runtimeInspector } from "behavon/inspector";
import { Source } from "./signal-source";

it("receives local signals without publishing a receiving endpoint", () => {
  type Local = { pulse: Signal; pair: Signal<[number, boolean]> };
  const port = Behavon.createPort<Local>({ pulse: Behavon.SignalType(), pair: Behavon.SignalType() });
  const calls: unknown[][] = [];
  const LocalOwner: Model<undefined, undefined, Local> = () => {
    const noop = Behavon.useCallback(() => {}, []);
    const record = Behavon.useCallback((...args: unknown[]) => { calls.push(args); }, []);
    const pulse = Behavon.useSignal(port, "pulse", noop);
    const pair = Behavon.useSignal(port, "pair", noop);
    Behavon.useListen(pulse, record);
    Behavon.useListen(pair, record);
    Behavon.useExport(port, "pulse");
    Behavon.useExport(port, "pair");
    return undefined;
  };
  const owner = Behavon.createModel(LocalOwner, undefined);
  owner.pulse();
  owner.pair(0, false);
  expect(calls).toEqual([[], [0, false]]);
  expect(Behavon.getInterface(owner).endpoints).toHaveLength(2);
  owner.dispose();
});

it("switches callback and sender on commit without duplicating a listener", async () => {
  const x = Behavon.createModel(Source, undefined);
  const y = Behavon.createModel(Source, undefined);
  const seen: string[] = [];
  let change!: (step: number) => void;
  function Owner() {
    const [step, setStep] = Behavon.useState(0);
    const events = Behavon.usePort(step < 3 ? x : y);
    const label = step < 2 ? "A" : "B";
    const record = Behavon.useCallback((n: number) => { seen.push(label + n); }, [label]);
    Behavon.useListen(events.send, record);
    Behavon.useEffect(() => { change = setStep; }, [setStep]);
  }
  const owner = Behavon.createModel(Owner, undefined);
  const collector = createInspectionCollector();
  try {
    const id = runtimeInspector.getModelId(owner)!;
    expect(collector.getModel(id)?.hooks).toContainEqual(expect.objectContaining({
      kind: "connect", listener: true, destinationModelId: id, signal: "send", status: "active",
    }));
    expect(collector.getRelationshipGraph().relations.filter(r => r.kind === "connection")).toEqual([]);
    expect(collector.getRelationshipGraph(id).relations.filter(r => r.kind === "listener")).toEqual([
      expect.objectContaining({
        sourceModelId: runtimeInspector.getModelId(x), signal: "send", listenerModelId: id, hookIndex: 3, status: "active",
      }),
    ]);
    for (const step of [1, 2, 3]) {
      change(step);
      x.send(step);
      await Promise.resolve();
      x.send(10 + step);
      y.send(20 + step);
    }
    expect(seen).toEqual(["A1", "A11", "A2", "B12", "B3", "B23"]);
    y.dispose();
    expect(() => y.send(0)).toThrow();
    change(2);
    await Promise.resolve();
    x.send(30);
    expect(seen.at(-1)).toBe("B30");
  } finally {
    collector.disconnect();
    owner.dispose();
    x.dispose();
  }
  expect(seen).toHaveLength(7);
});

it("rejects unmanaged and foreign callbacks without retaining failed registrations", () => {
  const source = Behavon.createModel(Source, undefined);
  const calls: number[] = [];
  let foreign!: (n: number) => void;
  function Other() {
    const record = Behavon.useCallback((n: number) => { calls.push(n); }, []);
    Behavon.useEffect(() => { foreign = record; }, [record]);
  }
  const other = Behavon.createModel(Other, undefined);
  function Invalid(record: (n: number) => void) {
    const events = Behavon.usePort(source);
    Behavon.useListen(events.send, record);
  }
  for (const fn of [foreign, (n: number) => { calls.push(n); }]) {
    expect(() => Behavon.createModel(Invalid, fn)).toThrow("managed callback from the same Model");
    source.send(0);
  }
  expect(calls).toEqual([]);
  other.dispose();
  source.dispose();
});

it.each([true, false])("dispatches in registration order and skips disposed owners (Slot first %s)", slotFirst => {
  const source = Behavon.createModel(Source, undefined);
  const calls: string[] = [];
  const port = Behavon.createPort<{ receive: Slot<[number]> }>({ receive: Behavon.SlotType() });
  function SlotOwner() {
    const events = Behavon.usePort(source);
    const receive = Behavon.useCallback(() => { calls.push("slot"); }, []);
    const slot = Behavon.useSlot(port, "receive", receive);
    Behavon.useConnect(events.send, slot);
  }
  function Listener(name: string) {
    const events = Behavon.usePort(source);
    const record = Behavon.useCallback((n: number) => {
      calls.push(name);
      if (n === 2) later.dispose();
    }, [name]);
    Behavon.useListen(events.send, record);
  }
  const slot = () => Behavon.createModel(SlotOwner, undefined);
  const first = slotFirst ? slot() : undefined;
  const listener = Behavon.createModel(Listener, "first");
  const wiring = first ?? slot();
  const later = Behavon.createModel(Listener, "later");
  source.send(1);
  source.send(2);
  listener.dispose();
  source.send(3);
  const order = slotFirst ? ["slot", "first"] : ["first", "slot"];
  expect(calls).toEqual([...order, "later", ...order, "slot"]);
  wiring.dispose();
  source.dispose();
});

it("rejects replacing a Listener with a Slot connection at the same Hook position", () => {
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", `
    import B from "behavon";
    const port = B.createPort({ fire: B.SignalType() });
    const sink = B.createPort({ receive: B.SlotType() });
    const calls = [];
    process.once("uncaughtException", error => calls.push(error.message));
    const source = B.createModel(() => {
      const noop = B.useCallback(() => {}, []);
      B.useSignal(port, "fire", noop);
      B.useExport(port, "fire");
    }, undefined);
    let switchMode;
    const owner = B.createModel(() => {
      const [manual, change] = B.useState(false);
      const src = B.usePort(source);
      const record = B.useCallback(() => { calls.push("received"); }, []);
      const slot = B.useSlot(sink, "receive", record);
      B.useEffect(() => { switchMode = change; return () => { calls.push("disposed"); }; }, [change]);
      if (manual) B.useConnect(src.fire, slot);
      else B.useListen(src.fire, record);
    }, undefined);
    source.fire();
    switchMode(true);
    await new Promise(resolve => setImmediate(resolve));
    source.fire();

    source.dispose();
    console.log(JSON.stringify(calls));
  `], { encoding: "utf8" });
  expect(JSON.parse(output)).toEqual(["received", "disposed", "Changed connection Hook"]);
});

it("continues synchronous delivery before reporting a rejected listener once", () => {
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", `
    import B from "behavon";
    const port = B.createPort({ fire: B.SignalType() });
    const calls = [];
    process.on("unhandledRejection", reason => calls.push(reason.message));
    const owner = B.createModel(() => {
      const noop = B.useCallback(() => {}, []);
      const fire = B.useSignal(port, "fire", noop);
      B.useExport(port, "fire");
      const fail = B.useCallback(() => Promise.reject(new Error("rejected")), []);
      const record = B.useCallback(() => { calls.push("later"); }, []);
      B.useListen(fire, fail);
      B.useListen(fire, record);
    }, undefined);
    owner.fire();
    calls.push("returned");
    await new Promise(resolve => setImmediate(resolve));
    owner.dispose();
    console.log(JSON.stringify(calls));
  `], { encoding: "utf8" });
  expect(JSON.parse(output)).toEqual(["later", "returned", "rejected"]);
});

it("defers new listeners until the next delivery and stops on a synchronous error", () => {
  const source = Behavon.createModel(Source, undefined);
  const calls: string[] = [];
  function Late() {
    const events = Behavon.usePort(source);
    const record = Behavon.useCallback(() => { calls.push("late"); }, []);
    Behavon.useListen(events.send, record);
    return undefined;
  }
  let late: ReturnType<typeof add> | undefined;
  function add() { return Behavon.createModel(Late, undefined); }
  function First() {
    const events = Behavon.usePort(source);
    const record = Behavon.useCallback((n: number) => {
      calls.push("first");
      late ??= add();
      if (n < 0) throw new Error("listener failure");
    }, []);
    Behavon.useListen(events.send, record);
    return undefined;
  }
  const first = Behavon.createModel(First, undefined);
  source.send(0);
  expect(calls).toEqual(["first"]);
  expect(() => source.send(-1)).toThrow("listener failure");
  source.send(1);
  expect(calls).toEqual(["first", "first", "first", "late"]);
  late?.dispose();
  first.dispose();
  source.dispose();
});


it("BUG-145: warns once for an unregistered connection source in development builds and never in production builds", () => {
  type SlotOnlyPort = { event: Slot<[number]> };
  const slotOnlyPort = Behavon.createPort<SlotOnlyPort>({ event: Behavon.SlotType() });
  const SlotOnly: Model<undefined, undefined, SlotOnlyPort> = () => {
    const body = Behavon.useCallback((_value: number) => undefined, []);
    Behavon.useSlot(slotOnlyPort, "event", body);
    return undefined;
  };
  const from = Behavon.createModel(SlotOnly, undefined);
  const to = Behavon.createModel(SlotOnly, undefined);
  function Connector(): undefined {
    const fromPort = Behavon.usePort(from);
    const toPort = Behavon.usePort(to);
    // Invalid authoring probe: a Slot passed where a Signal is expected.
    Behavon.useConnect(fromPort.event as never, toPort.event);
    return undefined;
  }
  const original = console.warn;
  const messages: unknown[] = [];
  console.warn = (...args: unknown[]) => { messages.push(args[0]); };
  try {
    const connector = Behavon.createModel(Connector, undefined);
    connector.dispose();
  } finally {
    console.warn = original;
  }
  if (process.env.BEHAVON_TEST_QA === "1") {
    expect(messages).toEqual([]);
  } else {
    expect(messages).toEqual(["Behavon connection source 'event' has no Signal registration"]);
  }
  to.dispose();
  from.dispose();
});
