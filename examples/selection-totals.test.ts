import { expect, it } from "vitest";
import Behavon from "behavon";
import { SelectionTotals } from "./selection-totals";

it("moves 20 and changes the denominator without changing the total", async () => {
  const model = Behavon.createModel(SelectionTotals, undefined);
  const read = Behavon.getSnapshot(model.frame);
  try {
    await expect.poll(read).toMatchObject({ a: 30, b: 30, total: 60 });
    model.run({ moved: true, onlyB: true, visibleTotal: false, backend: "js" });
    await expect.poll(read).toMatchObject({ a: 10, b: 50, total: 60, denominator: 60, backend: "js" });
    model.run({ moved: true, onlyB: true, visibleTotal: true, backend: "js" });
    await expect.poll(read).toMatchObject({ denominator: 50 });
    model.run({ moved: false, onlyB: false, visibleTotal: false, backend: "js" });
    await expect.poll(read).toMatchObject({ a: 30, b: 30, total: 60, denominator: 60 });
  } finally {
    model.dispose();
  }
});

it("keeps only the latest request when toggled continuously", async () => {
  const model = Behavon.createModel(SelectionTotals, undefined);
  try {
    model.run({ moved: true, onlyB: true, visibleTotal: true, backend: "js" });
    model.run({ moved: false, onlyB: false, visibleTotal: false, backend: "js" });
    await expect.poll(Behavon.getSnapshot(model.frame)).toMatchObject({ a: 30, b: 30, denominator: 60 });
  } finally {
    model.dispose();
  }
});

it("does not publish a pending result after disposal", async () => {
  const model = Behavon.createModel(SelectionTotals, undefined);
  const read = Behavon.getSnapshot(model.frame);
  let notifications = 0;
  const unsubscribe = Behavon.subscribe(model.frame)(() => { notifications++; });
  model.run({ moved: true, onlyB: true, visibleTotal: true, backend: "js" });
  expect(read()).toBeNull();
  model.dispose();
  const afterDispose = notifications;
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(notifications).toBe(afterDispose);
  unsubscribe();
});
