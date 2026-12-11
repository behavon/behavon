import { describe, expect, it } from "vitest";
import Behavon, { type Model, type ModelInstance, type Signal, type Slot } from "../../src/index.js";
import { createInspectionCollector, runtimeInspector } from "../../src/inspector.js";
import { inspectModelInstanceForTests } from "../../src/internal/model-inspection.js";

interface OutPort {
  readonly fire: Signal;
  readonly ping: Signal;
}
interface InPort {
  readonly recv: Slot;
  readonly other: Slot;
}
interface HubPort extends OutPort, InPort {}

const outPort = Behavon.createPort<OutPort>({ fire: Behavon.SignalType(), ping: Behavon.SignalType() });
const inPort = Behavon.createPort<InPort>({ recv: Behavon.SlotType(), other: Behavon.SlotType() });
const hubPort = Behavon.createPort<HubPort>({
  fire: Behavon.SignalType(),
  ping: Behavon.SignalType(),
  recv: Behavon.SlotType(),
  other: Behavon.SlotType(),
});

type Out = ModelInstance<undefined, undefined, OutPort>;
type In = ModelInstance<undefined, undefined, InPort>;

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

function makeSource(): Out {
  const Source: Model<undefined, undefined, OutPort> = () => {
    const body = Behavon.useCallback(() => undefined, []);
    Behavon.useSignal(outPort, "fire", body);
    Behavon.useExport(outPort, "fire");
    Behavon.useSignal(outPort, "ping", body);
    Behavon.useExport(outPort, "ping");
    return undefined;
  };
  return Behavon.createModel(Source, undefined);
}

function makeDestination(hits?: string[], name?: string): In {
  const Destination: Model<undefined, undefined, InPort> = () => {
    const body = Behavon.useCallback(() => {
      if (hits !== undefined && name !== undefined) hits.push(name);
    }, []);
    Behavon.useSlot(inPort, "recv", body);
    Behavon.useSlot(inPort, "other", body);
    return undefined;
  };
  return Behavon.createModel(Destination, undefined);
}

describe("connections of a disposed Model", () => {
  it("are invalidated in the order in which they became active, whether the Model owns, feeds, or receives them", () => {
    const [a, c, e, g] = [makeSource(), makeSource(), makeSource(), makeSource()];
    const [b, d, f, h] = [makeDestination(), makeDestination(), makeDestination(), makeDestination()];
    // The hub has Signals and Slots, and owns a connection between two other Models.
    const Hub: Model<undefined, undefined, HubPort> = () => {
      const body = Behavon.useCallback(() => undefined, []);
      Behavon.useSignal(hubPort, "fire", body);
      Behavon.useExport(hubPort, "fire");
      Behavon.useSignal(hubPort, "ping", body);
      Behavon.useExport(hubPort, "ping");
      Behavon.useSlot(hubPort, "recv", body);
      Behavon.useSlot(hubPort, "other", body);
      Behavon.useConnect(Behavon.usePort(c).fire, Behavon.usePort(d).recv);
      return undefined;
    };
    const collector = createInspectionCollector();
    const hub = Behavon.createModel(Hub, undefined);
    const link = (connect: () => void): ModelInstance<undefined, undefined> => {
      const Link: Model<undefined, undefined> = () => {
        connect();
        return undefined;
      };
      return Behavon.createModel(Link, undefined);
    };
    const links = [
      link(() => Behavon.useConnect(Behavon.usePort(a).fire, Behavon.usePort(hub).recv)),
      link(() => Behavon.useConnect(Behavon.usePort(hub).fire, Behavon.usePort(b).recv)),
      link(() => Behavon.useConnect(Behavon.usePort(e).fire, Behavon.usePort(hub).other)),
      link(() => Behavon.useConnect(Behavon.usePort(hub).ping, Behavon.usePort(f).recv)),
      link(() => Behavon.useConnect(Behavon.usePort(g).ping, Behavon.usePort(hub).recv)),
      link(() => Behavon.useConnect(Behavon.usePort(hub).fire, Behavon.usePort(h).other)),
    ];
    try {
      const names = new Map<number | undefined, string>(
        Object.entries({ a, b, c, d, e, f, g, h, hub }).map(([name, model]) => [runtimeInspector.getModelId(model), name]),
      );
      const changes = (change: "connected" | "disconnected"): string[] =>
        collector.getEvents().flatMap((event) =>
          event.type === "connection-changed" && event.change === change
            ? [`${names.get(event.sourceModelId)}.${event.signal}->${names.get(event.destinationModelId)}.${event.slot} ${event.status}`]
            : [],
        );
      expect(changes("connected").map((line) => line.split(" ")[0])).toEqual([
        "c.fire->d.recv",
        "a.fire->hub.recv",
        "hub.fire->b.recv",
        "e.fire->hub.other",
        "hub.ping->f.recv",
        "g.ping->hub.recv",
        "hub.fire->h.other",
      ]);

      hub.dispose();

      expect(changes("disconnected")).toEqual([
        "c.fire->d.recv ownerDisposed",
        "a.fire->hub.recv invalid",
        "hub.fire->b.recv invalid",
        "e.fire->hub.other invalid",
        "hub.ping->f.recv invalid",
        "g.ping->hub.recv invalid",
        "hub.fire->h.other invalid",
      ]);
    } finally {
      for (const model of links) model.dispose();
      for (const model of [a, b, c, d, e, f, g, h]) model.dispose();
      collector.disconnect();
    }
  });

  it("leave the source's other connections deliverable while an owner of several connections is disposed", () => {
    const hits: string[] = [];
    const source = makeSource();
    const destinations = ["one", "two", "three", "four"].map((name) => makeDestination(hits, name));
    const kept = makeDestination(hits, "kept");
    const Owner: Model<undefined, undefined> = () => {
      const fire = Behavon.usePort(source).fire;
      Behavon.useConnect(fire, Behavon.usePort(destinations[0]).recv);
      Behavon.useConnect(fire, Behavon.usePort(destinations[1]).recv);
      Behavon.useConnect(fire, Behavon.usePort(destinations[2]).recv);
      Behavon.useConnect(fire, Behavon.usePort(destinations[3]).recv);
      return undefined;
    };
    const Keeper: Model<undefined, undefined> = () => {
      Behavon.useConnect(Behavon.usePort(source).fire, Behavon.usePort(kept).recv);
      return undefined;
    };
    const owner = Behavon.createModel(Owner, undefined);
    const keeper = Behavon.createModel(Keeper, undefined);
    const seen: string[][] = [];
    // Fire the Signal each time one of the owner's connections is reported gone.
    const unsubscribe = runtimeInspector.subscribe((event) => {
      if (event.type !== "connection-changed" || event.change !== "disconnected") return;
      hits.length = 0;
      source.fire();
      seen.push(hits.slice());
    });
    try {
      owner.dispose();
      expect(seen).toEqual([
        ["two", "three", "four", "kept"],
        ["three", "four", "kept"],
        ["four", "kept"],
        ["kept"],
      ]);
      hits.length = 0;
      source.fire();
      expect(hits).toEqual(["kept"]);
      // The source's index holds the remaining connection only.
      expect(inspectModelInstanceForTests(source).outboundConnections?.get("fire")).toHaveLength(1);
      keeper.dispose();
      expect(inspectModelInstanceForTests(source).outboundConnections?.get("fire")).toBeUndefined();
      const again = Behavon.createModel(Keeper, undefined);
      // A connection made after the sweep is delivered after the one that stayed.
      const late = makeDestination(hits, "late");
      const Late: Model<undefined, undefined> = () => {
        Behavon.useConnect(Behavon.usePort(source).fire, Behavon.usePort(late).recv);
        return undefined;
      };
      const lateOwner = Behavon.createModel(Late, undefined);
      hits.length = 0;
      source.fire();
      expect(hits).toEqual(["kept", "late"]);
      lateOwner.dispose();
      late.dispose();
      again.dispose();
    } finally {
      unsubscribe();
      for (const model of [...destinations, kept, source]) model.dispose();
    }
  });

  it("follow a connection to the destination it was retargeted to", async () => {
    const hits: string[] = [];
    const source = makeSource();
    const first = makeDestination(hits, "first");
    const second = makeDestination(hits, "second");
    interface WirePort {
      readonly retarget: Signal;
    }
    const wirePort = Behavon.createPort<WirePort>({ retarget: Behavon.SignalType() });
    const Wire: Model<undefined, undefined, WirePort> = () => {
      const [moved, setMoved] = Behavon.useState(false);
      const one = Behavon.usePort(first);
      const two = Behavon.usePort(second);
      Behavon.useConnect(Behavon.usePort(source).fire, moved ? two.recv : one.recv);
      const retarget = Behavon.useCallback(() => setMoved(true), [setMoved]);
      Behavon.useSignal(wirePort, "retarget", retarget);
      Behavon.useExport(wirePort, "retarget");
      return undefined;
    };
    const collector = createInspectionCollector();
    const wire = Behavon.createModel(Wire, undefined);
    const disconnected = (): number =>
      collector.getEvents().filter((event) => event.type === "connection-changed" && event.change === "disconnected").length;
    try {
      wire.retarget();
      await settle();
      const afterRetarget = disconnected();

      // The first destination no longer receives the connection, so disposing it leaves the connection alone.
      first.dispose();
      expect(disconnected()).toBe(afterRetarget);
      source.fire();
      expect(hits).toEqual(["second"]);

      second.dispose();
      expect(disconnected()).toBe(afterRetarget + 1);
      source.fire();
      expect(hits).toEqual(["second"]);
    } finally {
      wire.dispose();
      source.dispose();
      // The destinations are disposed above unless an expectation failed first.
      for (const model of [first, second]) {
        try {
          model.dispose();
        } catch {
          // Already disposed.
        }
      }
      collector.disconnect();
    }
  });
});
