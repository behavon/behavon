import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import {
  LolliRecipeDemo,
  cClause,
  cFact,
  gAtom,
  gBang,
  gLinImp,
  gOne,
  gPlus,
  gTensor,
  gTop,
  gWith,
  resolveTerm,
  rewriteProgramRequireBefore,
  runLolliQuery,
  toggleSearchPolicy,
} from "./lolli";

const settle = () => Promise.resolve();

const a = gAtom("a");
const b = gAtom("b");
const c = gAtom("c");

describe("Lolli Interpreter (en)", () => {
  it("evaluates core linear logic connectives through the English re-exports", () => {
    expect(runLolliQuery({ persistent: [], linear: [cFact(a)], goal: a }).provable).toBe(true);
    expect(runLolliQuery({ persistent: [], linear: [cFact(a)], goal: gTensor(a, a) }).provable).toBe(false);
    expect(runLolliQuery({ persistent: [cFact(a)], linear: [], goal: gTensor(a, a) }).provable).toBe(true);
    expect(runLolliQuery({ persistent: [], linear: [], goal: gOne() }).provable).toBe(true);
    expect(runLolliQuery({ persistent: [], linear: [cFact(a)], goal: gWith(a, a) }).provable).toBe(true);
    expect(runLolliQuery({ persistent: [], linear: [cFact(a)], goal: gPlus(b, a) }).provable).toBe(true);
    expect(runLolliQuery({ persistent: [], linear: [cFact(a), cFact(b)], goal: gTop() }).provable).toBe(true);
    expect(runLolliQuery({ persistent: [cFact(a)], linear: [], goal: gBang(a) }).provable).toBe(true);
    expect(runLolliQuery({ persistent: [cFact(a)], linear: [cFact(b)], goal: gBang(a) }).provable).toBe(false);
    expect(runLolliQuery({ persistent: [], linear: [], goal: gLinImp(cFact(a), a) }).provable).toBe(true);
    expect(
      runLolliQuery({
        persistent: [cClause(c, gTensor(a, b))],
        linear: [cFact(a), cFact(b)],
        goal: c,
      }).provable,
    ).toBe(true);
    expect(resolveTerm(a, new Map())).toEqual(a);
  });

  it("toggles search policy, clears stale result on policy change, and rewrites programs", async () => {
    expect(toggleSearchPolicy("dfs")).toBe("bfs");
    expect(toggleSearchPolicy("bfs")).toBe("dfs");

    const rewritten = rewriteProgramRequireBefore([cClause(b, a)], "b", c);
    expect(rewritten).toHaveLength(1);

    const demo = Behavon.createModel(LolliRecipeDemo, undefined);
    const readView = async () => {
      await settle();
      return Behavon.getSnapshot(demo.view)();
    };

    expect((await readView())?.status).toBe("idle");
    expect((await readView())?.policy).toBe("dfs");

    demo.run();
    const afterRun = await readView();
    expect(afterRun?.status).toBe("exhausted");
    expect(afterRun?.provable).toBe(true);

    // BUG-061: switching search policy clears the previous policy's result.
    demo.togglePolicy();
    const afterToggle = await readView();
    expect(afterToggle?.policy).toBe("bfs");
    expect(afterToggle?.status).toBe("idle");
    expect(afterToggle?.steps).toBe(0);
    expect(afterToggle?.events).toEqual([]);

    demo.requireInspect();
    expect((await readView())?.status).toBe("idle");

    demo.reset();
    const afterReset = await readView();
    expect(afterReset?.policy).toBe("dfs");
    expect(afterReset?.status).toBe("idle");

    demo.dispose();
  }, 20_000);
});
