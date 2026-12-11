// Runs the examples in docs/ko/ exactly as written (extracted by scripts/extract-doc-examples.mjs)
// and checks the results each page states.
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import Behavon, { bag, term, type Model, type Signal } from "behavon";
import { Deadline } from "behavon/time";
import { outputOf, settle, settleChain } from "./support";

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

  it("extracts at least one example from every API page", () => {
    const pages = readdirSync(new URL("../../docs/ko/api/", import.meta.url))
      .filter((name) => name.endsWith(".md"))
      .map((name) => name.replace(/\.md$/, ""));
    const examples = readdirSync(new URL("./.generated/", import.meta.url));
    expect(pages.filter((page) => !examples.some((name) => name.startsWith(`api-${page}-`)))).toEqual([]);
  });
});

describe("English documentation", () => {
  const korean = new URL("../../docs/ko/", import.meta.url);
  const english = new URL("../../docs/en/", import.meta.url);
  const pagesIn = (root: URL) => [
    ...readdirSync(root).filter((name) => name.endsWith(".md")),
    ...readdirSync(new URL("api/", root)).map((name) => `api/${name}`),
  ].sort();
  // Drops a trailing // comment, but not a // inside a string on the same line (a URL, for example).
  const withoutComment = (line: string) => {
    let quote = "";
    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      if (quote !== "") {
        if (char === "\\") index += 1;
        else if (char === quote) quote = "";
      } else if (char === "\"" || char === "'" || char === "`") {
        quote = char;
      } else if (char === "/" && line[index + 1] === "/") {
        return line.slice(0, index);
      }
    }
    return line;
  };
  const codeBlocks = (text: string) => [...text.replace(/\r\n/g, "\n").matchAll(/```\w*\n([\s\S]*?)```/g)].map(([, code]) => code
    .split("\n")
    .map((line) => withoutComment(line).trimEnd())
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

  it("compares the text after // inside a string and drops only real comments", () => {
    const block = (line: string) => `\`\`\`ts\n${line}\n\`\`\`\n`;
    expect(codeBlocks(block("const u = \"ws://a/?t=1\"; // 주석"))).toEqual(["const u = \"ws://a/?t=1\";"]);
    expect(codeBlocks(block("const u = 'ws://a/?t=1'; // comment"))).toEqual(["const u = 'ws://a/?t=1';"]);
    expect(codeBlocks(block("const u = `ws://a/${\"//\"}`; // comment"))).toEqual(["const u = `ws://a/${\"//\"}`;"]);
    expect(codeBlocks(block("const s = \"a\\\"//b\"; // comment"))).toEqual(["const s = \"a\\\"//b\";"]);
    expect(codeBlocks(block("  // only a comment"))).toEqual([""]);
    expect(codeBlocks(block("uiHostUrl: \"ws://127.0.0.1:9229/?token=A\",")))
      .not.toEqual(codeBlocks(block("uiHostUrl: \"ws://10.9.9.9:1/?token=WRONG\",")));
  });

  it("contains no Korean text", () => {
    for (const page of pagesIn(english)) {
      expect(readFileSync(new URL(page, english), "utf8"), page).not.toMatch(/[가-힣]/);
    }
  });

  it("keeps root README.md and README.ko.md heading structure and code blocks aligned", () => {
    const enReadme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
    const koReadme = readFileSync(new URL("../../README.ko.md", import.meta.url), "utf8");
    const headingLevels = (text: string) => {
      const levels: string[] = [];
      let inFence = false;
      for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
        if (/^`{3,}/.test(line)) {
          inFence = !inFence;
          continue;
        }
        if (!inFence && /^#{1,6}\s/.test(line)) {
          levels.push(line.match(/^#+/)![0]);
        }
      }
      return levels;
    };
    expect(headingLevels(enReadme)).toEqual(headingLevels(koReadme));
    expect(codeBlocks(enReadme)).toEqual(codeBlocks(koReadme));
    // README.md only allows the single "한국어" language-switch label
    expect(enReadme.replace("한국어", "")).not.toMatch(/[가-힣]/);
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

  it("keeps the timer of the current stay only, even after leaving and entering in one synchronous block", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const flush = () => vi.advanceTimersByTimeAsync(0);
    const { Loader, loader } = await import("./.generated/machines-10");
    await flush();
    expect(outputOf(loader)).toEqual(term("loading", 1));
    await vi.advanceTimersByTimeAsync(3000);
    expect(outputOf(loader)).toBe("failed");
    loader.dispose();

    const fresh = Behavon.createModel(Loader, undefined);
    fresh.start();
    await flush();
    await vi.advanceTimersByTimeAsync(2000);
    fresh.cancel();
    fresh.start();
    await flush();
    expect(outputOf(fresh)).toEqual(term("loading", 2));
    await vi.advanceTimersByTimeAsync(1500); // the first stay's timer was due here
    expect(outputOf(fresh)).toEqual(term("loading", 2));
    await vi.advanceTimersByTimeAsync(1500);
    expect(outputOf(fresh)).toBe("failed");
    fresh.dispose();
  });

  it("applies only the response of the current stay and leaves no unhandled rejection", async () => {
    const requests: Array<{ url: string; resolve(body: unknown): void }> = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => new Promise((resolve, reject) => {
      requests.push({ url, resolve: (body) => resolve({ json: async () => body }) });
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    })));
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);
    try {
      const { Fetcher, fetcher } = await import("./.generated/machines-11");
      await settleChain();
      expect(outputOf(fetcher)).toEqual(term("loading", 1));
      requests[0].resolve("data");
      await vi.waitFor(() => expect(outputOf(fetcher)).toBe("ready"));
      fetcher.dispose();

      const fresh = Behavon.createModel(Fetcher, undefined);
      fresh.start();
      await settleChain();
      fresh.cancel();
      fresh.start();
      await settleChain();
      await settleChain();
      expect(requests.map((request) => request.url)).toEqual(["/data?run=1", "/data?run=1", "/data?run=2"]);
      requests[1].resolve("first");
      await settleChain();
      expect(outputOf(fresh)).toEqual(term("loading", 2));
      requests[2].resolve("second");
      await vi.waitFor(() => expect(outputOf(fresh)).toBe("ready"));
      fresh.dispose();
      await settleChain();
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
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

describe("docs/ko/testing.md", () => {
  it("reads the published value after one microtask and disposes the instance", async () => {
    const { Counter, counter, before, after } = await import("./.generated/testing-1");
    expect(before).toBe(0);
    expect(after).toBe(5);
    expect(() => counter.dispose()).toThrow(/dispose\(\) called more than once/);
    const fresh = Behavon.createModel(Counter, 10);
    const read = Behavon.getSnapshot(fresh.view);
    fresh.add(1);
    expect(read()).toBe(10);
    await Promise.resolve();
    expect(read()).toBe(11);
    fresh.dispose();
  });

  it("needs a macrotask, not one microtask, for a Future that awaits", async () => {
    const { Loader, loader, afterMicrotask, afterMacrotask, waitUntil } = await import("./.generated/testing-2");
    expect(afterMicrotask).toBe("pending");
    expect(afterMacrotask).toBe("loaded");
    expect(() => loader.dispose()).toThrow(/dispose\(\) called more than once/);
    const fresh = Behavon.createModel(Loader, undefined);
    const read = Behavon.getSnapshot(fresh.view);
    await waitUntil(() => read() === "loaded");
    expect(read()).toBe("loaded");
    fresh.dispose();
    await expect(waitUntil(() => false)).rejects.toThrow(/did not hold/);
  });

  it("expires a Deadline only when the test clock reaches dueAt", async () => {
    const { timer, observer, beforeDue, afterDue, expirations, tasks } = await import("./.generated/testing-3");
    expect(beforeDue).toBe(0);
    expect(afterDue).toBe(1);
    expect(expirations).toEqual([{ dueAt: 1000, now: 1000 }]);
    expect(tasks).toEqual([]);
    expect(() => observer.dispose()).toThrow(/dispose\(\) called more than once/);
    expect(() => timer.dispose()).toThrow(/dispose\(\) called more than once/);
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

it("publishes nested selection cells from the documented table", async () => {
  const { table, model } = await import("./.generated/api-useSelection-1");
  await settle();
  const doc = Behavon.getSnapshot(table)()!;
  const [row] = doc.selection;
  expect(row.__data__.id).toBe("B");
  expect(Array.from(doc.children(row), cell => cell.__data__)).toEqual([10, 20]);
  model.dispose();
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
  it("reads the updated value only after one microtask following a Signal call", async () => {
    const { counter, readCount } = await import("./.generated/api-useSignal-1");
    expect(readCount()).toBe(2);
    counter.increment(3);
    expect(readCount()).toBe(2);
    await Promise.resolve();
    expect(readCount()).toBe(5);
    counter.dispose();
  });
});

describe("docs/ko/api/useSlot.md", () => {
  it("logs the value delivered to a Slot via useConnect without warning", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { logger } = await import("./.generated/api-useSlot-1");
    expect(log).toHaveBeenCalledWith(1);
    expect(warn).not.toHaveBeenCalled();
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
    const { counter, panel, readCount } = await import("./.generated/api-useExport-1");
    expect(readCount()).toBe(0);
    expect(panel.count).toBe(counter.count);
    panel.dispose();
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

  it("tells how each request was accepted apart from its result", async () => {
    const { log, session } = await import("./.generated/api-useResource-2");
    await vi.waitFor(() => expect(log).toHaveLength(8));
    expect(log).toEqual([
      "open started pending",
      "open coalesced pending",
      "close queued pending",
      "same operation true",
      "open started opened",
      "open coalesced opened",
      "close queued closed",
      "close alreadySatisfied operation undefined",
    ]);
    await vi.waitFor(() => expect(outputOf(session)).toBe("closed"));
    session.dispose();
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

describe("docs/ko/api/time.md", () => {
  it("records the expiration of the armed Deadline with its due time", async () => {
    const { expirations, dueAt, timer, observer } = await import("./.generated/api-time-1");
    expect(expirations).toEqual([]);
    await vi.waitFor(() => expect(expirations).toHaveLength(1));
    expect(expirations[0].dueAt).toBe(dueAt);
    expect(expirations[0].now).toBeGreaterThanOrEqual(dueAt);
    observer.dispose();
    timer.dispose();
  });
  it("takes the first of the response and the expiration and drops the later one", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { Backend, Request, backend, timer, request } = await import("./.generated/api-time-2");
      await vi.advanceTimersByTimeAsync(0);
      expect(outputOf(request)).toBe("response: ok");
      await vi.advanceTimersByTimeAsync(5000); // the released wait never fires
      expect(outputOf(request)).toBe("response: ok");
      request.dispose(); timer.dispose(); backend.dispose();

      const freshBackend = Behavon.createModel(Backend, undefined);
      const freshTimer = Behavon.createModel(Deadline, {});
      const fresh = Behavon.createModel(Request, { backend: freshBackend, timer: freshTimer });
      fresh.send();
      await vi.advanceTimersByTimeAsync(0); // re-evaluated with "waiting"; the useMutable flag stays on
      expect(outputOf(fresh)).toBe("waiting");
      await vi.advanceTimersByTimeAsync(3000);
      expect(outputOf(fresh)).toBe("timeout");
      freshBackend.responded("late");
      await vi.advanceTimersByTimeAsync(0);
      expect(outputOf(fresh)).toBe("timeout");

      fresh.send();
      fresh.dispose(); // its useListen connections end with it
      expect(() => freshBackend.responded("after dispose")).not.toThrow();
      freshTimer.dispose(); freshBackend.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("docs/ko/api/transaction.md", () => {
  it("commits the first atomic transfer and rejects the overdraft", async () => {
    const { accounts } = await import("./.generated/api-transaction-2");
    await settle();
    expect(outputOf(accounts)).toBe("70 / 30");
    accounts.dispose();
  });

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

  it("changes one row in place through setAt.unsafe and reports the marked cells", async () => {
    const { heat, warmedCells } = await import("./.generated/api-useArrayState-3");
    const rows = outputOf(heat) as readonly Float32Array[];
    const row = rows[1];
    await settle();
    expect(Behavon.getSnapshot(warmedCells)()).toEqual(["(1,0)=0.5", "(1,1)=0.5", "(1,2)=0.5"]);
    expect(outputOf(heat)).toBe(rows);
    expect((outputOf(heat) as readonly Float32Array[])[1]).toBe(row);
    expect(Array.from(row)).toEqual([0.5, 0.5, 0.5]);
    heat.dispose();
  });

  it("restores the saved root array as is and reports every cell of the replaced row", async () => {
    const { Sheet, sheet, sheetChanges } = await import("./.generated/api-useArrayState-4");
    await settle();
    expect(outputOf(sheet)).toEqual([[1, 2], [3]]);
    expect(Behavon.getSnapshot(sheetChanges)()).toEqual(["0:0,1"]);
    sheet.dispose();

    const fresh = Behavon.createModel(Sheet, undefined);
    const original = outputOf(fresh) as readonly (readonly number[])[];
    fresh.save();
    fresh.edit(0, 1, 9);
    await settle();
    expect(outputOf(fresh)).toEqual([[1, 9], [3]]);
    expect(original).toEqual([[1, 2], [3]]); // the array received before the edit is unchanged
    expect(Behavon.getSnapshot(sheetChanges)()).toEqual(["0:1"]);
    fresh.restore();
    await settle();
    expect(outputOf(fresh)).toBe(original);
    expect(Behavon.getSnapshot(sheetChanges)()).toEqual(["0:0,1"]);
    fresh.dispose();
  });

  it("undoes a mixed plain/functional batch (V then F: 6) with the inverse patch", async () => {
    const { Editor, editor } = await import("./.generated/api-useArrayState-4");
    await settle();
    expect(outputOf(editor)).toEqual([0, 0]);
    editor.dispose();

    const fresh = Behavon.createModel(Editor, undefined);
    fresh.bump();
    await settle();
    expect(outputOf(fresh)).toEqual([6, 0]);
    fresh.undo();
    await settle();
    expect(outputOf(fresh)).toEqual([0, 0]);
    fresh.undo(); // nothing left to undo
    await settle();
    expect(outputOf(fresh)).toEqual([0, 0]);
    fresh.dispose();
  });

  it("gives a wrong inverse patch without an error when setAt follows setAt.unsafe in one batch", async () => {
    const { collectPatches } = await import("./.generated/api-useArrayState-4");
    type Patches = ReturnType<typeof collectPatches>;
    const run = async (both: boolean) => {
      const port = Behavon.createPort<{ go: Signal }>({ go: Behavon.SignalType() });
      const log: Array<Patches | string> = [];
      const Subject: Model<undefined, readonly number[], { go: Signal }> = () => {
        const [cells, setAt, dirty] = Behavon.useArrayState<readonly number[]>(() => [1, 0, 0]);
        const last = Behavon.useMutable<readonly number[]>(cells);
        Behavon.useEffect(() => {
          if (!dirty.isInitial && !dirty.isEmpty) {
            try { log.push(collectPatches(dirty, last.get(), cells)); } catch (error) { log.push((error as Error).message); }
          }
          last.set(cells);
        }, [cells, dirty, last]);
        const go = Behavon.useCallback(() => {
          setAt.unsafe(({ array, dirty }) => { array[0] += 1; dirty.mark(0); return { array, dirty }; });
          if (both) setAt([2], 7);
        }, [setAt]);
        Behavon.useSignal(port, "go", go);
        Behavon.useExport(port, "go");
        return cells;
      };
      const subject = Behavon.createModel(Subject, undefined);
      subject.go();
      await settle();
      const result = { cells: [...(outputOf(subject) as readonly number[])], log };
      subject.dispose();
      return result;
    };
    expect(await run(true)).toEqual({
      cells: [2, 0, 7],
      log: [{
        patches: [{ path: [0], value: 2 }, { path: [2], value: 7 }],
        inverse: [{ path: [0], value: 2 }, { path: [2], value: 0 }], // the right value for [0] is 1
      }],
    });
    expect(await run(false)).toEqual({ cells: [2, 0, 0], log: ["path [] was changed in place: no previous value"] });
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

describe("docs/ko/api/inspector.md", () => {
  it("checks refund outcomes and skips observation after cancellation", async () => {
    const { checkRefund } = await import("./.generated/api-inspector-2");
    const observe = vi.fn(async () => true);
    await expect(checkRefund(1, observe)).resolves.toBe("passed");
    await expect(checkRefund(2, async () => false)).resolves.toBe("failed");
    await expect(checkRefund(3, async () => undefined)).resolves.toBe("unavailable");
    await expect(checkRefund(4, observe, AbortSignal.abort())).resolves.toBe("cancelled");
    await expect(checkRefund(0, observe)).rejects.toThrow(TypeError);
    expect(observe).toHaveBeenCalledTimes(1);
  });

  it("masks the password in the exported session and replays it offline", async () => {
    const { collector, login, session, replay } = await import("./.generated/api-inspector-1");
    expect(outputOf(login)).toBe("kim");
    const text = JSON.stringify(session);
    expect(text).not.toContain("hunter2");
    expect(text).toContain("[hidden]");
    expect(collector.connected).toBe(false);
    expect(replay.getModels().some((model) => model.name === "Login")).toBe(true);
    login.dispose();
  });
});

describe("README.ko.md / README.md examples", () => {
  it("runs useFuture latest search example and cancels superseded requests", async () => {
    const aborted: string[] = [];
    const resolvers = new Map<string, (items: readonly string[]) => void>();
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      const q = decodeURIComponent(String(url).replace("/search?q=", ""));
      init?.signal?.addEventListener("abort", () => aborted.push(q), { once: true });
      return new Promise((resolve) => {
        resolvers.set(q, (items) => resolve({ json: async () => items }));
      });
    }));

    const { Search, search } = await import("./.generated/root-readme-2");
    await settleChain();
    expect(outputOf(search)).toBe("pending");
    search.dispose();
    expect(aborted).toEqual(["behavon"]);

    const fresh = Behavon.createModel(Search, "first");
    await settleChain();
    expect(outputOf(fresh)).toBe("pending");
    resolvers.get("first")?.(["alpha", "beta"]);
    await settleChain();
    await settleChain();
    expect(outputOf(fresh)).toBe("alpha, beta");
    fresh.dispose();
  });

  it("commits valid transfers and rolls back overdrawn transfers atomically", async () => {
    const { accounts } = await import("./.generated/root-readme-3");
    expect(outputOf(accounts)).toBe("70 / 30");
    accounts.transfer(20);
    expect(outputOf(accounts)).toBe("50 / 50");
    accounts.transfer(999);
    expect(outputOf(accounts)).toBe("50 / 50");
    accounts.dispose();
  });

  it("delivers Signal pulses to a decoupled Sink Slot wired via useConnect", async () => {
    const { source, sink, wiring } = await import("./.generated/root-readme-4");
    await settle();
    await settle();
    expect(outputOf(source)).toBe(1);
    expect(outputOf(sink)).toBe(1);
    source.tick();
    await settle();
    await settle();
    expect(outputOf(source)).toBe(2);
    expect(outputOf(sink)).toBe(2);
    wiring.dispose();
    sink.dispose();
    source.dispose();
  });

  it("exports a callable dynamic DevTools bridge setup helper", async () => {
    const { setupDevTools } = await import("./.generated/root-readme-5");
    expect(typeof setupDevTools).toBe("function");
  });
});

type GuardPort = { failure: import("behavon").Signal<readonly []>; request: import("behavon").Signal<readonly []> };
const guardPort = Behavon.createPort<GuardPort>({ failure: Behavon.SignalType(), request: Behavon.SignalType() });
const GuardSource: import("behavon").Model<undefined, undefined, GuardPort> = () => {
  const emit = Behavon.useCallback(() => {}, []);
  Behavon.useSignal(guardPort, "failure", emit);
  Behavon.useSignal(guardPort, "request", emit);
  Behavon.useExport(guardPort, "failure");
  Behavon.useExport(guardPort, "request");
  return undefined;
};
it("consumes three failures once in the documented guard", async () => {
  const { Guard } = await import("./.generated/api-useRules-1");
  const source = Behavon.createModel(GuardSource, undefined);
  const guard = Behavon.createModel(Guard, source);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    source.failure();
    source.failure();
    source.failure();
    source.request();
    source.request();
    expect(log.mock.calls).toEqual([["deny"], ["allow"]]);
  } finally {
    log.mockRestore();
    guard.dispose();
    source.dispose();
  }
});

it("receives private pings without a Slot or rules", async () => {
  const { received } = await import("./.generated/api-useListen-1");
  expect(received).toEqual([0, 7]);
});

describe("docs/ko/api/testing.md", () => {
  it("drives a Deadline-based Model with createTestDriver and createVirtualClock", async () => {
    const { first, clock, driver } = await import("./.generated/api-testing-1");
    expect(first).toEqual({ output: 1, previous: 0, changed: true });
    expect(clock.now()).toBe(350);
    expect(driver.alive).toBe(false);
  });
});
