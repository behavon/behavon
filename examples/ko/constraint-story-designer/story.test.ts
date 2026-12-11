import { describe, expect, it } from "vitest";
import Behavon, { type Model, type RewriteResult, type Term, type TypedModelRef } from "behavon";
import {
  StoryDesigner,
  StoryMachine,
  initialTerm,
  readDomains,
  type StoryDesignerPort,
  type StoryDesignerView,
} from "./story";

const settle = () => Promise.resolve();

async function snapshotOf(model: TypedModelRef<StoryDesignerPort>): Promise<StoryDesignerView> {
  await settle();
  const view = Behavon.getSnapshot(model.view)();
  expect(view).toBeDefined();
  return view!;
}

interface RewriteAgainReport {
  readonly first: RewriteResult;
  readonly second: RewriteResult;
  readonly termAfterFirst: Term;
  readonly transitionsInSecond: number;
}

// Runs the story machine to its fixed point, then rewrites once more.
const RewriteAgainHost: Model<{ readonly onReport: (report: RewriteAgainReport) => void }, undefined> = (input) => {
  const [, story] = Behavon.useMachine(StoryMachine, undefined, { notify: "manual", trace: { limit: 500 } });
  Behavon.useEffect(() => {
    const transitions = () => story.trace.read().filter((entry) => entry.kind === "transition").length;
    story.replaceTerm(initialTerm({ goal: "escape", ending: "revealed" }));
    const first = story.rewrite(100);
    const termAfterFirst = story.get().term;
    const before = transitions();
    const second = story.rewrite(100);
    input.onReport({ first, second, termAfterFirst, transitionsInSecond: transitions() - before });
  }, [story, input]);
  return undefined;
};

describe("Constraint Story Designer", () => {
  it("starts with all choices available and no conflicts", async () => {
    const designer = Behavon.createModel(StoryDesigner, undefined);
    const view = await snapshotOf(designer);

    expect(view.mode).toBe("free");
    expect(view.conflict).toBe(false);
    expect(view.fields.goal.available).toEqual(["escape", "expose"]);
    expect(view.fields.method.available).toEqual(["stealth", "bargain", "confront"]);
    expect(view.fields.ending.available).toEqual(["escaped", "revealed"]);
    expect(view.fields.goal.status).toBe("open");

    designer.dispose();
  });

  it("keeps the previous selection after an out-of-range value is rejected", async () => {
    const designer = Behavon.createModel(StoryDesigner, undefined);
    await snapshotOf(designer);

    expect(() => designer.select("goal", "bogus")).toThrow("Invalid selection: goal=bogus");
    expect((await snapshotOf(designer)).fields.goal.selected).toBeUndefined();
    expect(() => designer.setSelection({ ending: "zzz" })).toThrow("Invalid selection: ending=zzz");
    expect((await snapshotOf(designer)).fields.ending.selected).toBeUndefined();

    expect(() => designer.select("method", "bargain")).not.toThrow();
    expect(() => designer.setMode("tragic")).not.toThrow();
    expect(() => designer.clear("ending")).not.toThrow();
    const view = await snapshotOf(designer);
    expect(view.fields.method.selected).toBe("bargain");
    expect(view.activeGenreRules).toContain("genre:tragic");

    designer.dispose();
  });

  it("prunes incompatible choices and auto-forces method when goal and ending narrow it", async () => {
    const designer = Behavon.createModel(StoryDesigner, undefined);

    designer.select("goal", "escape");
    let view = await snapshotOf(designer);
    expect(view.fields.goal.status).toBe("selected");
    expect(view.fields.method.available).toEqual(["stealth", "bargain"]);
    expect(view.fields.ending.available).toEqual(["escaped", "revealed"]);

    designer.select("ending", "revealed");
    view = await snapshotOf(designer);
    expect(view.conflict).toBe(false);
    expect(view.fields.method.available).toEqual(["bargain"]);
    expect(view.fields.method.forced).toBe("bargain");
    expect(view.fields.method.status).toBe("forced");
    expect(view.trace.some((line) => line.startsWith("apply: prune:"))).toBe(true);

    designer.dispose();
  });

  it("propagates bidirectionally regardless of selection order", async () => {
    const first = Behavon.createModel(StoryDesigner, undefined);
    first.select("goal", "escape");
    first.select("ending", "revealed");

    const second = Behavon.createModel(StoryDesigner, undefined);
    second.select("ending", "revealed");
    second.select("goal", "escape");

    expect((await snapshotOf(first)).fields).toEqual((await snapshotOf(second)).fields);

    const third = Behavon.createModel(StoryDesigner, undefined);
    third.select("method", "confront");
    const view = await snapshotOf(third);
    expect(view.fields.goal.available).toEqual(["expose"]);
    expect(view.fields.goal.forced).toBe("expose");
    expect(view.fields.ending.available).toEqual(["revealed"]);
    expect(view.fields.ending.forced).toBe("revealed");

    first.dispose();
    second.dispose();
    third.dispose();
  });

  it("re-enables pruned values when a selection is cleared", async () => {
    const designer = Behavon.createModel(StoryDesigner, undefined);
    designer.select("goal", "escape");
    designer.select("ending", "revealed");
    expect((await snapshotOf(designer)).fields.method.available).toEqual(["bargain"]);

    designer.clear("ending");
    const view = await snapshotOf(designer);
    expect(view.fields.method.available).toEqual(["stealth", "bargain"]);
    expect(view.fields.method.status).toBe("open");

    designer.dispose();
  });

  it("detects constraint conflicts when incompatible values are explicitly forced", async () => {
    const designer = Behavon.createModel(StoryDesigner, undefined);
    designer.setSelection({ goal: "escape", method: "confront" });

    const view = await snapshotOf(designer);
    expect(view.conflict).toBe(true);
    expect(view.fields.goal.available).toEqual([]);
    expect(view.fields.method.available).toEqual([]);
    expect(view.fields.ending.available).toEqual([]);

    designer.reset();
    const afterReset = await snapshotOf(designer);
    expect(afterReset.conflict).toBe(false);
    expect(afterReset.fields.method.available).toEqual(["stealth", "bargain", "confront"]);

    designer.dispose();
  });

  it("switches genre constraints reflectively via ModePolicyMachine and re-propagates", async () => {
    const designer = Behavon.createModel(StoryDesigner, undefined);

    designer.setMode("tragic");
    let view = await snapshotOf(designer);
    expect(view.mode).toBe("tragic");
    expect(view.activeGenreRules).toEqual(["genre:tragic", "genre:tragic-single"]);
    expect(view.fields.ending.available).toEqual(["revealed"]);
    expect(view.fields.ending.forced).toBe("revealed");
    expect(view.fields.method.available).toEqual(["bargain", "confront"]);

    // Selecting goal=escape under tragic mode forces bargain.
    designer.select("goal", "escape");
    view = await snapshotOf(designer);
    expect(view.fields.method.forced).toBe("bargain");
    expect(view.conflict).toBe(false);

    // Switching to optimistic removes tragic rules and adds optimistic rules without duplicate label errors.
    designer.setMode("optimistic");
    view = await snapshotOf(designer);
    expect(view.mode).toBe("optimistic");
    expect(view.activeGenreRules).toEqual(["genre:optimistic", "genre:optimistic-single"]);
    expect(view.fields.method.available).toEqual(["stealth", "bargain"]);
    expect(view.fields.ending.available).toEqual(["escaped", "revealed"]);

    // Repeating the same mode is a safe no-op.
    designer.setMode("optimistic");
    expect((await snapshotOf(designer)).mode).toBe("optimistic");

    // Returning to free mode removes all genre rules.
    designer.setMode("free");
    view = await snapshotOf(designer);
    expect(view.mode).toBe("free");
    expect(view.activeGenreRules).toEqual([]);
    expect(view.trace.some((line) => line === "rule-added: genre:tragic")).toBe(true);
    expect(view.trace.some((line) => line === "rule-removed: genre:optimistic")).toBe(true);

    designer.dispose();
  });

  it("reports stuck with no further transition when rewritten again after propagation completes", () => {
    let report: RewriteAgainReport | undefined;
    Behavon.createModel(RewriteAgainHost, { onReport: (next) => (report = next) }).dispose();

    expect(report?.first.status).toBe("stuck");
    expect(report?.first.steps).toBeGreaterThan(0);
    expect(readDomains(report!.first.term).method).toEqual(["bargain"]);
    expect(report?.second.status).toBe("stuck");
    expect(report?.second.steps).toBe(0);
    expect(report?.second.term).toBe(report?.termAfterFirst);
    expect(report?.transitionsInSecond).toBe(0);
  });
});
