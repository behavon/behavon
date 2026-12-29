// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoCases } from "./cases";
import { createDemoHost } from "./demo-host";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Follows the "things to try" of a guide on the real demo case, in the order the guide gives them.
// The cases whose guide is followed by their own screen test are not repeated here.

let container: HTMLElement;
let host: ReturnType<typeof createDemoHost>;

/** Lets `ms` of the fake services' time pass. */
const wait = (ms: number) => act(async () => {
  await vi.advanceTimersByTimeAsync(ms);
});

async function open(id: string) {
  await act(async () => {
    host.show(id);
  });
  await wait(1);
}

const all = (selector: string) => [...container.querySelectorAll(`[data-case] ${selector}`)];
const texts = (selector: string) => all(selector).map((item) => item.textContent);
const text = (selector: string) => container.querySelector(`[data-case] ${selector}`)?.textContent;
const button = (label: string) => all("button").find((item) => item.textContent === label) as HTMLButtonElement;

async function click(target: string | Element) {
  const element = typeof target === "string" ? button(target) : target;
  expect(element, String(target)).toBeDefined();
  await act(async () => {
    (element as HTMLElement).click();
  });
  await wait(1);
}

async function type(label: string, value: string) {
  const field = container.querySelector(`[data-case] input[aria-label='${label}']`) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await wait(1);
}

async function choose(label: string, value: string) {
  const field = container.querySelector(`[data-case] select[aria-label='${label}']`) as HTMLSelectElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await wait(1);
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  host = createDemoHost(container, demoCases);
});

afterEach(async () => {
  await act(async () => host.dispose());
  container.remove();
  vi.useRealTimers();
});

describe("the things to try of a demo guide", () => {
  it("counter", async () => {
    await open("counter");
    const count = () => text("output");
    await click("+1");
    expect(count()).toBe("1");
    await click("-1");
    expect(count()).toBe("0");
    await click("+5");
    expect(count()).toBe("5");
    await click("Reset");
    expect(count()).toBe("0");
  });

  it("todo-list", async () => {
    await open("todo-list");
    const items = () => texts("li label");
    const left = () => text("footer span");
    await type("Task", "Do the laundry");
    await click("Add");
    expect(items()).toHaveLength(3);
    expect(left()).toBe("3 left");

    await click(all("li input[type='checkbox']")[0] as Element);
    expect(left()).toBe("2 left");

    await click("Active");
    expect(items()).toHaveLength(2);
    await click("Completed");
    expect(items()).toHaveLength(1);

    // Added while Completed is on: not in the list, only counted.
    await type("Task", "Clean up");
    await click("Add");
    expect(items()).toHaveLength(1);
    expect(left()).toBe("3 left");
    await click("All");
    expect(items()).toHaveLength(4);

    await click("Clear completed");
    expect(items()).toHaveLength(3);
  });

  it("team-board", async () => {
    await open("team-board");
    const progress = () => text("[aria-label='Progress']");
    await click("Kim");
    expect(button("Add for Kim")).toBeDefined();
    // Once someone is picked, clicking them again does not go back to nobody.
    await click("Kim");
    expect(button("Add for Kim")).toBeDefined();

    await type("New task", "Write the doc");
    await click("Add for Kim");
    expect(text("li span")).toBe("Kim");

    await click(all("li input[type='checkbox']")[0] as Element);
    expect(progress()).toBe("1/1 done (100%)");

    // The tick is not stored on the server, so reloading clears it.
    await click("Reload from server");
    expect(texts("li label")).toHaveLength(1);
    expect(progress()).toBe("0/1 done (0%)");
  });

  it("search", async () => {
    await open("search");
    const results = () => texts("[aria-label='Results'] li");
    const log = () => texts("[aria-label='Log'] li");
    const status = () => text("[role='status']");
    const term = "Search term";
    const slow = "slow";

    await type(term, "pear");
    await wait(300);
    expect(results()).toEqual(["pear"]);

    await type(term, slow);
    await wait(1_000);
    expect(status()).toBe("Searching…");
    await wait(1_000);
    expect(status()).toBe("Search done");
    expect(results()).toEqual([]);

    // A new search before the slow one is over cancels it.
    await type(term, "");
    await wait(300);
    await type(term, slow);
    await wait(500);
    await type(term, "pear");
    await wait(300);
    expect(results()).toEqual(["pear"]);
    expect(log()).toContain("Cancelled: slow");
  });

  it("upload-queue", async () => {
    await open("upload-queue");
    const entries = () => texts("li");
    const names = "File names (comma-separated)";
    const failing = "fail.txt";

    await type(names, "a, b, c");
    await click("Upload");
    await wait(1_000);
    expect(entries()).toEqual(["a: Done", "b: Uploading", "c: Queued"]);

    // Cancelling the current file lets the next one start.
    await click("Cancel current upload");
    expect(entries()).toEqual(["a: Done", "b: Cancelled", "c: Uploading"]);
    await wait(1_000);
    expect(entries()[2]).toBe("c: Done");

    await type(names, `${failing}, d`);
    await click("Upload");
    await wait(2_000);
    expect(entries()[3]).toContain(`${failing}: Failed`);
    expect(entries()[4]).toBe("d: Done");

    await click("Clear finished");
    expect(entries()).toHaveLength(2);
    expect(entries()[0]).toBe("b: Cancelled");
    expect(entries()[1]).toContain(failing);
  });

  it("db-session", async () => {
    await open("db-session");
    const connection = () => text("[aria-label='Connection']");
    const status = () => text("[role='status']");
    const rows = () => all("tbody tr").length;
    const run = "Run query";

    expect(connection()).toBe("Connecting…");
    await wait(500);
    expect(connection()).toBe("Connected");

    await click(run);
    await wait(2_000);
    expect(rows()).toBe(3);
    expect(text("tbody tr")).toBe("Choi91000");
    await type("Minimum total", "0");
    await click(run);
    await wait(2_000);
    expect(rows()).toBe(4);

    // Closing while a query runs: the query finishes first, then the connection closes.
    await type("Minimum total", "10000");
    await click(run);
    await click("Close connection");
    await wait(3_000);
    expect(status()).toBe("Query done");
    expect(rows()).toBe(3);
    expect(connection()).toBe("Not connected");

    await click("Reconnect");
    await wait(500);
    expect(connection()).toBe("Connected");

    // Cancelling drops the connection with the query.
    await click(run);
    await click("Cancel");
    await wait(500);
    expect(status()).toBe("Query cancelled");
    expect(connection()).toBe("Not connected");
    expect(button("Reconnect")).toBeDefined();
  });

  it("quote-request", async () => {
    await open("quote-request");
    const best = () => text("[aria-label='Lowest price']");
    const answers = () => texts("ol li");
    const item = "Item";
    const request = "Request quotes";

    await type(item, "pen");
    await type("Quantity", "10");
    await click(request);
    await wait(400);
    expect(best()).toBe("Lowest: Ganada 1100");
    await wait(500);
    expect(best()).toBe("Lowest: Dara 1000");
    await wait(600);
    expect(best()).toBe("Lowest: Maba 900");

    await type(item, "screw");
    await click(request);
    await wait(1_500);
    expect(answers()).toContain("Ganada: Not available");

    // The late answers of the first request do not get into the list of the second.
    await type(item, "pen");
    await click(request);
    await wait(400);
    await type(item, "ruler");
    await click(request);
    await wait(1_500);
    expect(text("[role='status']")).toBe("ruler × 10: 3 answers");
    expect(answers()).toHaveLength(3);
  });

  it("bank-transfer", async () => {
    await open("bank-transfer");
    const balances = () => texts("ul[aria-label='Accounts'] li");
    const alert = () => text("[role='alert']");
    const amount = "Amount";
    const transfer = "Transfer";

    await click(transfer);
    expect(balances()).toEqual(["Kim: 8500", "Lee: 4000", "Fees: 500"]);

    await type(amount, "10000");
    await click(transfer);
    expect(alert()).toBeDefined();
    expect(balances()).toEqual(["Kim: 8500", "Lee: 4000", "Fees: 500"]);

    await type(amount, "1000");
    await click(transfer);
    expect(alert()).toBeUndefined();
    expect(balances()).toEqual(["Kim: 7000", "Lee: 5000", "Fees: 1000"]);

    // The fee account cannot be the receiver.
    await choose("To account", "bank");
    await click(transfer);
    expect(alert()).toBeDefined();
    expect(balances()).toEqual(["Kim: 7000", "Lee: 5000", "Fees: 1000"]);
  });

  it("library-circulation", async () => {
    await open("library-circulation");
    const book = (id: string) => text(`[data-book='${id}']`);
    const member = (id: string) => text(`[data-member='${id}']`);
    const historyItems = () => texts("ol[aria-label='History'] li");
    const alert = () => text("[role='alert']");

    // Step 1: borrow b1 as A, reserve b1 as B and C
    await click("Borrow");
    await choose("Member", "B");
    await click("Reserve");
    await choose("Member", "C");
    await click("Reserve");

    // Step 2: return b1 as A -> assigned to B in one history entry
    await choose("Member", "A");
    await click("Return");
    expect(book("b1")).toBe("b1 Computer Architecture: Reserved (B) · Queue: C");
    expect(member("A")).toBe("Member A (0/2): None");
    expect(historyItems()).toHaveLength(4);
    expect(historyItems().at(-1)).toBe("return:b1:A [member:A, reservation:b1, book:b1]");

    // Step 3: Undo restores before return, Redo reapplies assignment
    await click("Undo");
    expect(book("b1")).toBe("b1 Computer Architecture: Borrowed (A) · Queue: B, C");
    expect(member("A")).toBe("Member A (1/2): b1");
    await click("Redo");
    expect(book("b1")).toBe("b1 Computer Architecture: Reserved (B) · Queue: C");

    // Step 4: Start over, borrow b1 and b2 as A, then try b3 -> rolled back and excluded from history
    await open("library-circulation");
    await click("Borrow");
    await choose("Book", "b2");
    await click("Borrow");
    await choose("Book", "b3");
    await click("Borrow");
    expect(alert()).toContain("borrow limit (2)");
    expect(book("b3")).toBe("b3 Database Systems: Available");
    expect(historyItems()).toHaveLength(2);
  });

  it("market-simulation", async () => {
    const next = "Next step";
    const orders = () => [
      ...texts("ol[aria-label='Trades this step'] li"),
      ...texts("ol[aria-label='Refusals this step'] li"),
    ];
    await open("market-simulation");
    expect(texts("ul[aria-label='Prices'] li")).toEqual([]);

    await click(next);
    expect(texts("ul[aria-label='Prices'] li")).toHaveLength(3);
    // Only the two random traders place orders at step 1.
    expect(orders().length).toBeGreaterThan(0);
    for (const line of orders()) expect(line).toMatch(/^Random [AB] /);

    await click(next);
    await click(next);
    const first = text("main");

    // Starting over and taking the same number of steps gives the same result.
    await open("market-simulation");
    await click(next);
    await click(next);
    await click(next);
    expect(text("main")).toBe(first);
  });

  it("linear-logic-kitchen, starting with the batter", async () => {
    await open("linear-logic-kitchen");
    await click("Batter");
    expect(text("output")).toBe("Batter: Cooked");
    await click("Dough");
    expect(text("output")).toBe("Dough: Not enough ingredients");
  });

  it("elevator, calling the same floor twice", async () => {
    await open("elevator");
    const floor = () => text("output");
    const calls = () => all("p")[1]?.textContent;
    const move = "Move one step";
    await click("Call floor 3");
    await click("Call floor 3");
    expect(calls()).toBe("Calls: 3, 3");
    await click(move);
    await click(move);
    expect(floor()).toBe("3");
    // Two calls, so it stops twice.
    await click(move);
    expect(calls()).toBe("Calls: 3");
    await click(move);
    expect(floor()).toBe("3");
    expect(calls()).toBe("No calls");
  });

  it("quote-request, the items one supplier does not carry", async () => {
    await open("quote-request");
    const answers = () => texts("ol li");
    await type("Item", "bolt");
    await click("Request quotes");
    await wait(1_500);
    expect(answers().filter((line) => line?.endsWith("Not available"))).toEqual(["Dara: Not available"]);
    await type("Item", "washer");
    await click("Request quotes");
    await wait(1_500);
    expect(answers().filter((line) => line?.endsWith("Not available"))).toEqual(["Maba: Not available"]);
  });

  it("bank-transfer, the fee account as the sender", async () => {
    await open("bank-transfer");
    const balances = () => texts("ul[aria-label='Accounts'] li");
    const before = balances();
    await choose("From account", "bank");
    await click("Transfer");
    expect(text("[role='alert']")).toBeDefined();
    expect(balances()).toEqual(before);
    expect(texts("ol li")).toEqual([]);
  });

  it("market-simulation, how a refusal reads", async () => {
    await open("market-simulation");
    const seen: string[] = [];
    for (let step = 0; step < 10; step += 1) {
      await click("Next step");
      for (const line of texts("ol[aria-label='Refusals this step'] li")) seen.push(line ?? "");
    }
    // "Not enough shares: ACME 0 < 2": what there is on the left, what is needed on the right.
    const shares = /: Not enough shares: (ACME|BOLT|CORE) (\d+) < (\d+)$/;
    const cash = /: Not enough cash: (\d+) < (\d+)$/;
    expect(seen.some((line) => shares.test(line))).toBe(true);
    for (const line of seen) {
      const numbers = shares.exec(line)?.slice(2) ?? cash.exec(line)?.slice(1);
      expect(numbers, line).toBeDefined();
      expect(Number(numbers?.[0]), line).toBeLessThan(Number(numbers?.[1]));
    }
  });

  it("peano-arithmetic", async () => {
    await open("peano-arithmetic");
    const term = () => text("code");
    expect(text("output")).toBe("3 * 4 = ?");
    const start = term();
    await click("One step");
    const second = term();
    expect(second).not.toBe(start);
    await click("One step");
    expect(term()).not.toBe(second);
    expect(text("output")).toBe("3 * 4 = ?");

    await click("Calculate");
    expect(text("output")).toBe("3 * 4 = 12");
    expect(button("One step").disabled).toBe(true);
    expect(button("Calculate").disabled).toBe(true);
  });

  it("boolean-simplifier", async () => {
    const step = "One step";
    const finished = "Nothing left to simplify";
    await open("boolean-simplifier");
    expect(text("output")).toBe("((false | p) & !!(q | true))");

    // Each step applies one law and records "law: the expression after it".
    let laws = 0;
    while (text("p") !== finished) {
      expect(button(step).disabled).toBe(false);
      await click(step);
      if (text("p") === finished) break;
      laws += 1;
      expect(texts("ol li")).toHaveLength(laws);
      expect(texts("ol li").at(-1)).toMatch(new RegExp(`^[a-z-]+: `));
      expect(texts("ol li").at(-1)?.endsWith(`: ${text("output")}`)).toBe(true);
      expect(laws).toBeLessThan(20);
    }
    // The click that found nothing to apply added no law and disabled the buttons.
    expect(laws).toBeGreaterThan(0);
    expect(texts("ol li")).toHaveLength(laws);
    expect(button(step).disabled).toBe(true);
    const result = text("output");
    // false | p = p; q | true = true; p & !!true = p, independently of the rewrite engine.
    expect(result).toBe("p");

    // To the end reaches the same expression in one click.
    await open("boolean-simplifier");
    await click("To the end");
    expect(text("output")).toBe(result);
    expect(text("p")).toBe(finished);
    expect(texts("ol li")).toHaveLength(laws);
    expect(button("To the end").disabled).toBe(true);
  });

  it("rule-compiler", async () => {
    await open("rule-compiler");
    expect(text("[data-target]")).toBe("g(42)");
    await click("Reverse f(X) → g(X)");
    expect(text("[data-outcome]")).toContain("(installed)");
    expect(text("[data-rules]")).toContain("undo");
    await click("Step the target");
    expect(text("[data-target]")).toBe("f(42)");
    await click("Reverse f(X, Y) → g(X)");
    expect(text("[data-outcome]")).toMatch(/^rejected: /);
  });

  it("reflective-interpreter", async () => {
    await open("reflective-interpreter");
    await click("Run with fuel 10");
    expect(text("output")).toBe("stuck");
    expect(text("[data-term]")).toBe("wrap(same(k), diff(x, y))");
    expect(texts("[data-trace] li")).toEqual(["dup @ [0]", "other @ [1]"]);
    await click("Run with fuel 1");
    expect(text("output")).toBe("limit");
    expect(texts("[data-trace] li")).toEqual(["dup @ [0]"]);
  });

  it("strategy-language", async () => {
    await open("strategy-language");
    await click("repeat(step)");
    expect(text("[data-original]")).toBe("success: c, applied 2 times");
    await click("seq(skip, seq(apply(ab), skip))");
    expect(text("[data-optimized]")).toBe("apply(ab)");
    expect(text("[data-original]")).toBe("success: b, applied 1 times");
    expect(text("[data-after]")).toBe("success: b, applied 1 times");
    await click("limit(1, seq(skip, apply(ab)))");
    expect(text("[data-optimized]")).toBe(text("[data-strategy]"));
    expect(text("[data-original]")).toBe("exhausted: a, applied 0 times");
    expect(text("[data-after]")).toBe("exhausted: a, applied 0 times");
  });

  // The English screens of these cases have no screen test of their own.
  it("reflective-workflow", async () => {
    await open("reflective-workflow");
    await click("Advance to pay");
    expect(text("output")).toBe("pay");
    await click("Insert inspect before ship");
    expect(text("[data-stages]")).toBe("order -> pay -> inspect -> ship");
    await click("Insert inspect before ship");
    expect(text("[role=alert]")).toContain("duplicate-stage");
    await click("Advance to ship");
    expect(text("output")).toBe("pay");
    await click("Advance to inspect");
    await click("Advance to ship");
    expect(text("output")).toBe("ship");
  });

  it("lolli-interpreter", async () => {
    await open("lolli-interpreter");
    await click("Run query");
    expect(text("output")).toBe("Provable");
    expect(text("[data-events-summary]")).toContain("first answer at entry 415");
    await click("Switch search policy");
    expect(text("[data-policy]")).toBe("bfs");
    await click("Run query");
    expect(text("output")).toBe("Provable");
    expect(text("[data-events-summary]")).toContain("first answer at entry 478");
    await click("Require inspect for bread");
    await click("Run query");
    expect(text("output")).toBe("Not provable");
    await click("Reset");
    await click("Run query");
    expect(text("output")).toBe("Provable");
  }, 20_000);
});
