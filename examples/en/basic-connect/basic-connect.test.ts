import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { createConnectedPair } from "./basic-connect";

const settle = () => Promise.resolve();

describe("basic-connect", () => {
  it("inspects Signal and Slot endpoints with getInterface", () => {
    const pair = createConnectedPair();
    expect(Behavon.getInterface(pair.sender).endpoints).toEqual([
      { name: "ping", signalRegistrations: 1, slotRegistrations: 0 },
    ]);
    expect(Behavon.getInterface(pair.receiver).endpoints).toEqual([
      { name: "onPing", signalRegistrations: 0, slotRegistrations: 1 },
      { name: "clear", signalRegistrations: 1, slotRegistrations: 0 },
    ]);
    pair.dispose();
  });

  it("delivers pings while connected and stops delivering after manual disconnect", async () => {
    const pair = createConnectedPair();
    const readSender = Behavon.getSnapshot(pair.sender.view);
    const readReceiver = Behavon.getSnapshot(pair.receiver.view);
    const readWiring = Behavon.getSnapshot(pair.wiring.view);

    pair.sender.ping("hello");
    await settle();
    expect(readSender()?.sentCount).toBe(1);
    expect(readReceiver()?.received).toEqual(["hello"]);
    expect(readWiring()?.connected).toBe(true);
    expect(readWiring()?.listenerCount).toBe(1);

    pair.wiring.sever();
    await settle();
    expect(readWiring()?.connected).toBe(false);

    pair.sender.ping("dropped");
    await settle();
    expect(readSender()?.sentCount).toBe(2);
    expect(readReceiver()?.received).toEqual(["hello"]);

    expect(readWiring()?.listenerCount).toBe(2);
    pair.receiver.clear();
    await settle();
    expect(readReceiver()?.received).toEqual([]);

    pair.dispose();
  });
});

const pairPolicy = Behavon.createRules({
  signals: { ping: true },
  rules: {
    pair: {
      facts: { messages: Behavon.Fact.take("ping", { count: 2 }) },
      verdict: () => true,
    },
  },
});

function Watch(input: { sender: ReturnType<typeof createConnectedPair>["sender"]; report: (hit: boolean) => void }) {
  const sender = Behavon.usePort(input.sender);
  const rules = Behavon.useRules(pairPolicy, { signals: { ping: sender.ping } });
  const record = Behavon.useCallback(() => { input.report(rules.ask("pair").matched); }, [rules, input]);
  Behavon.useListen(sender.ping, record);
  return undefined;
}

it("checks the two-event threshold privately before the next ping", () => {
  const pair = createConnectedPair();
  const hits: boolean[] = [];
  const watch = Behavon.createModel(Watch, { sender: pair.sender, report: (hit: boolean) => hits.push(hit) });
  pair.sender.ping("a");
  pair.sender.ping("b");
  expect(Behavon.getInterface(watch).endpoints).toEqual([]);
  watch.dispose();
  pair.sender.ping("c");
  expect(hits).toEqual([false, true]);
  pair.dispose();
});
