import { it, expect } from "vitest";
import Behavon from "behavon";
import { EventsModel, Order, Editor } from "./rules";

it("charges once per coupon, even on reentry, and drops expired events", () => {
  const events = Behavon.createModel(EventsModel, undefined);
  const results: Array<number | string> = [];
  let now = 0;
  const order = Behavon.createModel(Order, {
    events, clock: { now: () => now },
    report(value) {
      results.push(value);
      if (value === 45000) events.pay(50000);
    },
  });
  events.coupon(5000);
  events.failure();
  events.failure();
  events.failure();
  events.pay(50000);
  events.pay(50000);
  expect(results).toEqual(["blocked", 45000, 50000]);
  events.coupon(5000);
  events.pay(40000);
  events.pay(60000);
  expect(results.slice(-2)).toEqual([40000, 55000]);
  events.coupon(5000);
  now = 60000;
  events.pay(50000);
  expect(results.at(-1)).toBe(50000);
  expect(Behavon.getInterface(order).endpoints).toEqual([]);
  order.dispose();
  events.dispose();
});

it.each([false, true])("uses committed lock state (initially locked: %s)", locked => {
  const events = Behavon.createModel(EventsModel, undefined);
  const versions: string[] = [];
  const trace: string[] = [];
  const editor = Behavon.createModel(Editor, {
    events, locked, trace: value => trace.push(value), store: text => versions.push(text),
  });
  editor.edit("a");
  editor.save();
  events.lock(true);
  editor.edit("b");
  editor.save();
  if (!locked) events.lock(false);
  editor.edit("c");
  editor.save();
  expect(versions).toEqual(locked ? [] : ["a", "c"]);
  expect(trace).toEqual(locked ? [] : ["edit", "save", "edit", "save"]);
  expect(Behavon.getInterface(editor).endpoints.map(e => e.name)).toEqual(["edit", "save"]);
  editor.dispose();
  events.dispose();
});
