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

describe("Constraint Story Designer (en)", () => {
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

  it("propagates bidirectionally, clears selections, and detects conflicts", async () => {
    const designer = Behavon.createModel(StoryDesigner, undefined);
    let view = await snapshotOf(designer);
    expect(view.mode).toBe("free");
    expect(view.conflict).toBe(false);

    designer.select("goal", "escape");
    designer.select("ending", "revealed");
    view = await snapshotOf(designer);
    expect(view.fields.method.available).toEqual(["bargain"]);
    expect(view.fields.method.forced).toBe("bargain");
    expect(view.fields.method.status).toBe("forced");

    designer.clear("ending");
    view = await snapshotOf(designer);
    expect(view.fields.method.available).toEqual(["stealth", "bargain"]);
    expect(view.fields.method.status).toBe("open");

    designer.setSelection({ goal: "escape", method: "confront" });
    view = await snapshotOf(designer);
    expect(view.conflict).toBe(true);
    expect(view.fields.method.available).toEqual([]);

    designer.reset();
    view = await snapshotOf(designer);
    expect(view.conflict).toBe(false);
    expect(view.fields.method.available).toEqual(["stealth", "bargain", "confront"]);

    designer.dispose();
  });

  it("switches genre modes reflectively and reaches a fixed point", async () => {
    const designer = Behavon.createModel(StoryDesigner, undefined);
    designer.setMode("tragic");
    let view = await snapshotOf(designer);
    expect(view.activeGenreRules).toEqual(["genre:tragic", "genre:tragic-single"]);
    expect(view.fields.ending.forced).toBe("revealed");

    designer.setMode("optimistic");
    view = await snapshotOf(designer);
    expect(view.activeGenreRules).toEqual(["genre:optimistic", "genre:optimistic-single"]);

    designer.setMode("free");
    view = await snapshotOf(designer);
    expect(view.activeGenreRules).toEqual([]);
    designer.dispose();

    let report: RewriteAgainReport | undefined;
    Behavon.createModel(RewriteAgainHost, { onReport: (next) => (report = next) }).dispose();
    expect(report?.first.status).toBe("stuck");
    expect(readDomains(report!.first.term).method).toEqual(["bargain"]);
    expect(report?.second.status).toBe("stuck");
    expect(report?.second.steps).toBe(0);
    expect(report?.transitionsInSecond).toBe(0);
  });
});
