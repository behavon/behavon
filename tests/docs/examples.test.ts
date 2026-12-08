// Runs the examples in docs/ko/ exactly as written (extracted by scripts/extract-doc-examples.mjs)
// and checks the results each page states.
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import Behavon, { bag, term } from "behavon";
import { outputOf, settle } from "./support";

describe("documentation example coverage", () => {
  it("checks every extracted example in a docs test", () => {
    const directory = new URL("./", import.meta.url);
    const tests = ["examples.test.ts", "examples.dom.test.tsx"]
      .map((name) => readFileSync(new URL(name, directory), "utf8"))
      .join("\n");
    const examples = readdirSync(new URL("./.generated/", directory)).map((name) => name.replace(/\.tsx?$/, ""));
    expect(examples.length).toBeGreaterThan(0);
    expect(examples.filter((name) => !tests.includes(`./.generated/${name}"`))).toEqual([]);
  });
});

describe("English documentation", () => {
  const korean = new URL("../../docs/ko/", import.meta.url);
  const english = new URL("../../docs/en/", import.meta.url);
  const pagesIn = (root: URL) => [
    ...readdirSync(root).filter((name) => name.endsWith(".md")),
    ...readdirSync(new URL("api/", root)).map((name) => `api/${name}`),
  ].sort();
  const codeBlocks = (text: string) => [...text.replace(/\r\n/g, "\n").matchAll(/```\w*\n([\s\S]*?)```/g)].map(([, code]) => code
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, "").trimEnd())
    .filter((line) => line !== "")
    .join("\n"));

  it("has every page of the Korean documentation", () => {
    expect(pagesIn(english)).toEqual(pagesIn(korean));
  });

  it("shows the same code as the Korean documentation, apart from comments", () => {
    for (const page of pagesIn(korean)) {
      const read = (root: URL) => readFileSync(new URL(page, root), "utf8");
      expect(codeBlocks(read(english)), page).toEqual(codeBlocks(read(korean)));
    }
  });

  it("contains no Korean text", () => {
    for (const page of pagesIn(english)) {
      expect(readFileSync(new URL(page, english), "utf8"), page).not.toMatch(/[가-힣]/);
    }
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("docs/ko/getting-started.md", () => {
  it("calls the exported increment Signal", async () => {
    const { counter } = await import("./.generated/getting-started-1");
    expect(outputOf(counter)).toBe(1);
    counter.increment();
    await settle();
    expect(outputOf(counter)).toBe(2);
    counter.dispose();
  });
});

describe("docs/ko/machines.md", () => {
  it("cycles the traffic light one rule at a time", async () => {
    const { TrafficLight, light } = await import("./.generated/machines-1");
    await settle();
    expect(outputOf(light)).toBe("yellow");
    light.dispose();
    const fresh = Behavon.createModel(TrafficLight, undefined);
    expect(outputOf(fresh)).toBe("red");
    fresh.next();
    await settle();
    expect(outputOf(fresh)).toBe("green");
    fresh.next();
    await settle();
    expect(outputOf(fresh)).toBe("yellow");
    fresh.dispose();
  });

  it("applies a rule by name and reports stuck when it does not match", async () => {
    const { Turnstile, gate } = await import("./.generated/machines-2");
    await settle();
    expect(outputOf(gate)).toEqual({ state: "locked", last: "applied" });
    gate.dispose();
    const fresh = Behavon.createModel(Turnstile, undefined);
    expect(outputOf(fresh)).toEqual({ state: "locked", last: "none" });
    fresh.push();
    await settle();
    expect(outputOf(fresh)).toEqual({ state: "locked", last: "stuck" });
    fresh.coin();
    await settle();
    expect(outputOf(fresh)).toEqual({ state: "unlocked", last: "applied" });
    fresh.dispose();
  });

  it("carries the ordered item through each step", async () => {
    const { Order, order } = await import("./.generated/machines-3");
    await settle();
    expect(outputOf(order)).toEqual(term("shipped", "book"));
    order.dispose();
    const fresh = Behavon.createModel(Order, "book");
    expect(outputOf(fresh)).toEqual(term("order", "pending", "book"));
    fresh.next();
    await settle();
    expect(outputOf(fresh)).toEqual(term("order", "paid", "book"));
    fresh.dispose();
  });

  it("spends two coins for a drink and keeps the third", async () => {
    const { VendingMachine, vending } = await import("./.generated/machines-4");
    await settle();
    expect(outputOf(vending)).toEqual(bag("drink", "coin"));
    vending.dispose();
    const fresh = Behavon.createModel(VendingMachine, undefined);
    expect(outputOf(fresh)).toEqual(bag("coin", "coin", "coin"));
    fresh.buy();
    await settle();
    expect(outputOf(fresh)).toEqual(bag("drink", "coin"));
    fresh.dispose();
  });

  it("admits by condition and falls through to the next rule", async () => {
    const { adult, child } = await import("./.generated/machines-5");
    await settle();
    expect(outputOf(adult)).toBe("admitted");
    expect(outputOf(child)).toBe("rejected");
    adult.dispose();
    child.dispose();
  });

  it("stops at the limit and then at the simplest expression", async () => {
    const { Expression, expression } = await import("./.generated/machines-6");
    await settle();
    expect(outputOf(expression)).toEqual({ status: "stuck", term: "raining", steps: 1 });
    expression.dispose();
    const fresh = Behavon.createModel(Expression, undefined);
    fresh.simplify(1);
    await settle();
    expect(outputOf(fresh)).toEqual({ status: "limit", term: term("not", term("not", "raining")), steps: 1 });
    fresh.dispose();
  });

  it("refunds only after the refund rule is added", async () => {
    const { Order, order } = await import("./.generated/machines-7");
    await settle();
    expect(outputOf(order)).toEqual({ state: "refunded", rules: ["ship", "refund"] });
    order.dispose();
    const fresh = Behavon.createModel(Order, undefined);
    expect(outputOf(fresh)).toEqual({ state: "paid", rules: ["ship"] });
    fresh.refund();
    await settle();
    expect(outputOf(fresh)).toEqual({ state: "paid", rules: ["ship"] });
    fresh.allowRefund();
    await settle();
    expect(outputOf(fresh)).toEqual({ state: "paid", rules: ["ship", "refund"] });
    fresh.dispose();
  });

  it("lets the policy add a rule to the order machine", async () => {
    const { Order, Policy, order, policy } = await import("./.generated/machines-8");
    await settle();
    expect((outputOf(order) as { state: unknown }).state).toBe("refunded");
    expect(outputOf(policy)).toEqual(term("ok"));
    policy.dispose();
    order.dispose();
    const freshOrder = Behavon.createModel(Order, undefined);
    const freshPolicy = Behavon.createModel(Policy, freshOrder);
    freshOrder.refund();
    await settle();
    expect((outputOf(freshOrder) as { state: unknown }).state).toBe("paid");
    freshPolicy.allowRefund();
    freshPolicy.allowRefund();
    await settle();
    expect(outputOf(freshPolicy)).toEqual(term("ok"));
    freshPolicy.dispose();
    // The order machine keeps working after the policy is disposed.
    freshOrder.refund();
    await settle();
    expect((outputOf(freshOrder) as { state: unknown }).state).toBe("refunded");
    freshOrder.dispose();
  });

  it("reads the applied rules from the trace", async () => {
    const { light } = await import("./.generated/machines-9");
    await settle();
    await settle();
    expect(outputOf(light)).toEqual(["go: red -> green", "slow: green -> yellow"]);
    light.dispose();
  });
});

describe("docs/ko/core-concepts.md", () => {
  it("creates, disposes, and calls an exported Signal", async () => {
    const { counter, publicCounter } = await import("./.generated/core-concepts-1");
    expect(() => counter.dispose()).toThrow(/dispose\(\) called more than once/);
    await settle();
    expect(outputOf(publicCounter)).toBe(1);
    publicCounter.dispose();
  });
});

describe("docs/ko/scheduling.md", () => {
  it("applies three queued setters in one re-evaluation", async () => {
    const { Counter, counter } = await import("./.generated/scheduling-1");
    const fresh = Behavon.createModel(Counter, undefined);
    expect(outputOf(fresh)).toBe(0);
    await settle();
    expect(outputOf(fresh)).toBe(5);
    expect(outputOf(counter)).toBe(5);
    fresh.dispose();
    counter.dispose();
  });

  it("re-evaluates the observing Model when the observed result changes", async () => {
    const { engine, car, radio } = await import("./.generated/scheduling-2");
    await settle();
    expect(outputOf(engine)).toBe(3000);
    expect(outputOf(car)).toBe("rpm 3000");
    expect(outputOf(radio)).toBe("off");
    car.dispose();
    radio.dispose();
    engine.dispose();
  });

  it("stops at 3 when the Effect stops changing state", async () => {
    const { Steps, steps } = await import("./.generated/scheduling-3");
    const fresh = Behavon.createModel(Steps, undefined);
    expect(outputOf(fresh)).toBe(0);
    await settle();
    expect(outputOf(fresh)).toBe(3);
    expect(outputOf(steps)).toBe(3);
    fresh.dispose();
    steps.dispose();
  });
});

describe("docs/ko/lifecycle.md", () => {
  it("keeps the timer running until dispose and clears it on dispose", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const clearInterval = vi.spyOn(globalThis, "clearInterval");
    const { Ticker, ticker } = await import("./.generated/lifecycle-1");
    expect(clearInterval).toHaveBeenCalledTimes(1);
    expect(() => ticker.dispose()).toThrow(/dispose\(\) called more than once/);
    const fresh = Behavon.createModel(Ticker, undefined);
    expect(outputOf(fresh)).toBe(0);
    vi.advanceTimersByTime(1000);
    await settle();
    expect(outputOf(fresh)).toBe(1);
    fresh.dispose();
    expect(clearInterval).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("disposes the observing instance first and the observed instance after it", async () => {
    const { engine, car } = await import("./.generated/lifecycle-2");
    expect(() => car.dispose()).toThrow(/dispose\(\) called more than once/);
    expect(() => engine.dispose()).toThrow(/dispose\(\) called more than once/);
  });
});

describe("docs/ko/api/createModel.md", () => {
  it("returns an instance that is already disposed at the end of the example", async () => {
    const { Counter, counter } = await import("./.generated/api-createModel-1");
    expect(() => counter.dispose()).toThrow(/dispose\(\) called more than once/);
    const fresh = Behavon.createModel(Counter, 10);
    expect(outputOf(fresh)).toBe(10);
    fresh.increment();
    await settle();
    expect(outputOf(fresh)).toBe(11);
    fresh.dispose();
  });
});

describe("docs/ko/api/createPort.md", () => {
  it("reads the exported snapshot after the exported Signal runs", async () => {
    const { counter, read } = await import("./.generated/api-createPort-1");
    await settle();
    expect(read()).toBe(1);
    counter.dispose();
  });
});

describe("docs/ko/api/createId.md", () => {
  it("creates frozen identities of every documented form", async () => {
    const { transactionId, count, app, states } = await import("./.generated/api-createId-1");
    for (const id of [transactionId, count, app, app.user, app.settings.theme, states.balance]) {
      expect(typeof id).toBe("object");
    }
    expect(Object.isFrozen(app)).toBe(true);
    expect(Object.isFrozen(app.settings)).toBe(true);
  });
});

describe("docs/ko/api/getInterface.md", () => {
  it("lists the registered Signal", async () => {
    const { counter } = await import("./.generated/api-getInterface-1");
    expect(Behavon.getInterface(counter)).toEqual({
      endpoints: [{ name: "increment", signalRegistrations: 1, slotRegistrations: 0 }],
    });
    counter.dispose();
  });
});

describe("docs/ko/api/useModel.md", () => {
  it("updates the target input from the observing Model", async () => {
    const { counter, doubled } = await import("./.generated/api-useModel-1");
    await settle();
    expect(outputOf(counter)).toBe(1);
    expect(outputOf(doubled)).toBe(2);
    doubled.dispose();
    counter.dispose();
  });
});

describe("docs/ko/api/useState.md", () => {
  it("shows the initial result and the result after the Effect setters", async () => {
    const { Counter, counter } = await import("./.generated/api-useState-1");
    const fresh = Behavon.createModel(Counter, undefined);
    expect(outputOf(fresh)).toBe("count: 3");
    await settle();
    expect(outputOf(fresh)).toBe("count: 5");
    expect(outputOf(counter)).toBe("count: 5");
    fresh.dispose();
    counter.dispose();
  });
});

describe("docs/ko/api/useReducer.md", () => {
  it("shows 20 and then 26", async () => {
    const { Total, totalModel } = await import("./.generated/api-useReducer-1");
    const fresh = Behavon.createModel(Total, undefined);
    expect(outputOf(fresh)).toBe(20);
    await settle();
    expect(outputOf(fresh)).toBe(26);
    expect(outputOf(totalModel)).toBe(26);
    fresh.dispose();
    totalModel.dispose();
  });
});

describe("docs/ko/api/useMutable.md", () => {
  it("shows 0 and then 1", async () => {
    const { Sender, sender } = await import("./.generated/api-useMutable-1");
    const fresh = Behavon.createModel(Sender, undefined);
    expect(outputOf(fresh)).toBe(0);
    await settle();
    expect(outputOf(fresh)).toBe(1);
    expect(outputOf(sender)).toBe(1);
    fresh.dispose();
    sender.dispose();
  });
});

describe("docs/ko/api/useMemo.md", () => {
  it("shows 6", async () => {
    const { report } = await import("./.generated/api-useMemo-1");
    expect(outputOf(report)).toBe(6);
    report.dispose();
  });
});

describe("docs/ko/api/useCallback.md", () => {
  it("shows hello, Kim", async () => {
    const { greeter } = await import("./.generated/api-useCallback-1");
    expect(outputOf(greeter)).toBe("hello, Kim");
    greeter.dispose();
  });
});

describe("docs/ko/api/useEffect.md", () => {
  it("updates every second and clears the interval on dispose", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(1_000_000);
    const clearInterval = vi.spyOn(globalThis, "clearInterval");
    const { clock } = await import("./.generated/api-useEffect-1");
    expect(outputOf(clock)).toBe(0);
    vi.advanceTimersByTime(1000);
    await settle();
    expect(outputOf(clock)).toBe(1_001_000);
    clock.dispose();
    expect(clearInterval).toHaveBeenCalledTimes(1);
  });
});

describe("docs/ko/api/useSignal.md", () => {
  it("reads 2 after the Signal call and one microtask", async () => {
    const { counter, readCount } = await import("./.generated/api-useSignal-1");
    expect(readCount()).toBe(2);
    counter.dispose();
  });
});

describe("docs/ko/api/useSlot.md", () => {
  it("logs the value of a direct Slot call", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { logger } = await import("./.generated/api-useSlot-1");
    expect(log).toHaveBeenCalledWith(1);
    logger.dispose();
  });
});

describe("docs/ko/api/useConnect.md", () => {
  it("logs 0 on creation and 1 after increment", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { counter, logger } = await import("./.generated/api-useConnect-1");
    await settle();
    expect(log.mock.calls.map((call) => call[0])).toEqual([0, 1]);
    counter.dispose();
    logger.dispose();
  });
});

describe("docs/ko/api/useExport.md", () => {
  it("reads the exported snapshot id", async () => {
    const { counter, readCount } = await import("./.generated/api-useExport-1");
    expect(readCount()).toBe(0);
    counter.dispose();
  });
});

describe("docs/ko/api/usePort.md", () => {
  it("increments the target every second", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { counter, autoIncrement } = await import("./.generated/api-usePort-1");
    expect(outputOf(counter)).toBe(0);
    vi.advanceTimersByTime(1000);
    await settle();
    expect(outputOf(counter)).toBe(1);
    vi.advanceTimersByTime(1000);
    await settle();
    expect(outputOf(counter)).toBe(2);
    autoIncrement.dispose();
    counter.dispose();
  });
});

describe("docs/ko/api/useSnapshot.md", () => {
  it("publishes the root and the child value", async () => {
    const { weather, seoul } = await import("./.generated/api-useSnapshot-1");
    expect(Behavon.getSnapshot(weather)()).toEqual({ city: "Seoul" });
    expect(Behavon.getSnapshot(weather.temperature)()).toBe(22);
    seoul.dispose();
  });
});

describe("docs/ko/api/useFuture.md", () => {
  it("shows idle, then pending, then the joined response", async () => {
    const responses: Array<(body: readonly string[]) => void> = [];
    const fetch = vi.fn(() => new Promise((resolve) => {
      responses.push((body) => resolve({ json: async () => body }));
    }));
    vi.stubGlobal("fetch", fetch);
    const { Search, search } = await import("./.generated/api-useFuture-1");
    const fresh = Behavon.createModel(Search, "behavon");
    expect(outputOf(fresh)).toBe("idle");
    await vi.waitFor(() => expect(outputOf(fresh)).toBe("pending"));
    for (const respond of responses) respond(["a", "b"]);
    await vi.waitFor(() => expect(outputOf(fresh)).toBe("a, b"));
    await vi.waitFor(() => expect(outputOf(search)).toBe("a, b"));
    fresh.dispose();
    expect(fetch).toHaveBeenCalledWith("/search?q=behavon", expect.objectContaining({ signal: expect.anything() }));
    search.dispose();
  });
});

describe("docs/ko/api/useResource.md", () => {
  it("opens when the socket connects and sends after that", async () => {
    const sockets: FakeSocket[] = [];
    class FakeSocket extends EventTarget {
      readonly sent: string[] = [];
      constructor(readonly url: string) {
        super();
        sockets.push(this);
      }
      send(message: string): void {
        this.sent.push(message);
      }
      close(): void {}
    }
    vi.stubGlobal("WebSocket", FakeSocket);
    const { chat } = await import("./.generated/api-useResource-1");
    expect(outputOf(chat)).toBe("opening");
    expect(() => chat.send("too early")).toThrow(/requires an open resource/);
    sockets[0].dispatchEvent(new Event("open"));
    await vi.waitFor(() => expect(outputOf(chat)).toBe("open"));
    chat.send("hello");
    expect(sockets[0].url).toBe("wss://example.com/chat");
    expect(sockets[0].sent).toEqual(["hello"]);
    chat.dispose();
  });
});

describe("docs/ko/api/useMachine.md", () => {
  it("opens the door once and stays open when the rule does not match", async () => {
    const { Door, door } = await import("./.generated/api-useMachine-1");
    await settle();
    expect(outputOf(door)).toBe("opened");
    door.close();
    await settle();
    expect(outputOf(door)).toBe("closed");
    door.dispose();
    const fresh = Behavon.createModel(Door, undefined);
    expect(outputOf(fresh)).toBe("closed");
    fresh.dispose();
  });
});

describe("docs/ko/api/transaction.md", () => {
  it("moves 30 in one transaction", async () => {
    const { accounts } = await import("./.generated/api-transaction-1");
    await settle();
    expect(outputOf(accounts)).toBe("70 / 30");
    accounts.dispose();
  });
});

describe("docs/ko/api/useArrayState.md", () => {
  it("tracks dirty coordinates across element edits and appended rows", async () => {
    const { Matrix, dirtyLog, matrix } = await import("./.generated/api-useArrayState-1");
    await settle();
    expect(outputOf(matrix)).toEqual([[1, 12], [3, 4], [5, 6]]);
    matrix.dispose();

    const fresh = Behavon.createModel(Matrix, undefined);
    expect(Behavon.getSnapshot(dirtyLog)()).toEqual(["(0,0)=1", "(0,1)=2", "(1,0)=3", "(1,1)=4"]);
    const initialRow1 = (outputOf(fresh) as readonly (readonly number[])[])[1];
    fresh.add(0, 1, 10);
    await settle();
    expect(Behavon.getSnapshot(dirtyLog)()).toEqual(["(0,1)=12"]);
    expect((outputOf(fresh) as readonly (readonly number[])[])[1]).toBe(initialRow1);
    fresh.appendRow([5, 6]);
    await settle();
    expect(Behavon.getSnapshot(dirtyLog)()).toEqual(["(2,0)=5", "(2,1)=6"]);
    fresh.dispose();
  });

  it("coordinates hierarchical two-Model aggregation through useModel", async () => {
    const { Cells, Groups, cells, groups } = await import("./.generated/api-useArrayState-2");
    await settle();
    expect(outputOf(groups)).toEqual(["Alpha:0", "B:5", "C:0"]);
    groups.dispose();
    cells.dispose();

    const freshCells = Behavon.createModel(Cells, { seq: 0, rowCount: 2 });
    const freshGroups = Behavon.createModel(Groups, freshCells);
    expect(outputOf(freshGroups)).toEqual(["A:0", "B:0"]);
    freshCells.editCell(1, 0, 5);
    await settle();
    expect(outputOf(freshGroups)).toEqual(["A:0", "B:5"]);
    freshGroups.renameGroup(0, "Alpha");
    await settle();
    expect(outputOf(freshGroups)).toEqual(["Alpha:0", "B:5"]);
    freshGroups.addGroup("C");
    await settle();
    expect(outputOf(freshGroups)).toEqual(["Alpha:0", "B:5", "C:0"]);
    freshGroups.dispose();
    freshCells.dispose();
  });
});
