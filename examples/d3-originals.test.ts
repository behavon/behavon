import { afterEach, expect, it, vi } from "vitest";
import Behavon from "behavon";
import { Original } from "./d3-originals";

afterEach(() => { vi.useRealTimers(); });

it("keeps B and C by key as they move and creates a new A after removal", () => {
  vi.useFakeTimers();
  const model = Behavon.createModel(Original, "letters");
  const read = Behavon.getSnapshot(model.view);
  function letters() {
    const frame = read();
    if (frame?.kind !== "letters") throw Error("Missing letters");
    return frame;
  }
  try {
    model.act("ABC");
    vi.advanceTimersByTime(750);
    const [a,b,c] = letters().rows;
    model.act("BCD");
    vi.advanceTimersByTime(5000);
    const next = letters();
    expect([next.entered,next.updated,next.exited]).toEqual(["D","BC","A"]);
    const [left,middle,right] = next.rows;
    expect(left).toBe(b);
    expect(middle).toBe(c);
    expect(right!.__data__).toBe("D");
    model.act("ABC");
    expect([...letters().rows][0]).not.toBe(a);
    model.act("auto");
    const auto = letters();
    vi.advanceTimersByTime(2500);
    expect(letters()).not.toBe(auto);
  } finally { model.dispose(); }
});

it("matches the 2008 Census leader and changes brackets and reuses retained targets", () => {
  const model = Behavon.createModel(Original, "states");
  const read = Behavon.getSnapshot(model.view);
  function bars() {
    const frame = read();
    if (frame?.kind !== "states") throw Error("Missing ranking");
    return [...frame.rows];
  }
  try {
    const a = bars();
    expect(a).toHaveLength(10);
    model.act("Under 5 Years");
    const b = bars();
    expect(b[0]!.__data__.state).toBe("UT");
    const previousUtah = b[0]!.__data__;
    model.act("5 to 13 Years");
    const next = bars();
    expect(next[0]).toBe(b[0]);
    expect(next[0]!.__data__).not.toBe(previousUtah);
    expect(next[0]!.__data__.value).not.toBe(previousUtah.value);
    expect(next[0]!.__data__.valueAt("Under 5 Years")).toBe(previousUtah.value);
    expect(previousUtah.valueAt("5 to 13 Years")).toBe(next[0]!.__data__.value);
    model.act("65 Years and Over");
    expect(bars()[0]!.__data__.state).toBe("FL");
  } finally { model.dispose(); }
});

it("collapses and reopens Flare through the Model while retaining the root", () => {
  const model = Behavon.createModel(Original, "tree");
  const read = Behavon.getSnapshot(model.view);
  const frame = read();
  try {
    if (frame?.kind !== "tree") throw Error("Missing tree");
    const root = [...frame.nodes].find(n => n.__data__.uid === 0)!;
    expect(frame.nodes.length).toBe(35);
    model.act(root.__data__);
    expect([...frame.nodes]).toEqual([root]);
    expect(frame.links.length).toBe(0);
    model.act(root.__data__);
    expect(frame.nodes.length).toBe(35);
    expect(frame.links.length).toBe(34);
  } finally { model.dispose(); }
});

it("moves Alaska from fifth to first using the Census age proportions and retains its target", () => {
  const model = Behavon.createModel(Original, "states");
  const read = Behavon.getSnapshot(model.view);
  try {
    const before = read()!;
    if (before.kind !== "states") throw Error("Missing ranking");
    const alaska = [...before.rows][4];
    expect(alaska.__data__.state).toBe("AK");
    expect(alaska.__data__.value).toBeCloseTo(74257 / 686293, 12);
    model.act("14 to 17 Years");
    const after = read()!;
    if (after.kind !== "states") throw Error("Missing ranking");
    expect([...after.rows][0]).toBe(alaska);
    expect(alaska.__data__.value).toBeCloseTo(42153 / 686293, 12);
  } finally {model.dispose();}
});

it("retains the visible parent and its incoming link while folding a subtree", () => {
  const model = Behavon.createModel(Original, "tree");
  const read = Behavon.getSnapshot(model.view);
  function tree() {
    const frame = read();
    if (frame?.kind !== "tree") throw Error("Missing tree");
    return frame;
  }
  try {
    const parent = [...tree().nodes].find(n => n.__data__.name === "analytics")!;
    const incoming = () => [...tree().links].find(n => n.__data__.target === parent.__data__);
    const edge = incoming()!;
    expect(edge).toBeDefined();
    model.act(parent.__data__);
    expect(tree().nodes.length).toBe(42);
    expect(incoming()).toBe(edge);
    const child = [...tree().nodes].find(n => n.__data__.name === "cluster")!;
    expect(child).toBeDefined();
    model.act(parent.__data__);
    expect(tree().nodes.length).toBe(35);
    expect([...tree().nodes].includes(parent)).toBe(true);
    expect([...tree().nodes].includes(child)).toBe(false);
    expect(incoming()).toBe(edge);
    expect([...tree().links].some(n => n.__data__.source === parent.__data__)).toBe(false);
    const collapsed = tree();
    model.act(child.__data__);
    expect(tree()).toBe(collapsed);
    model.act(parent.__data__);
    expect(tree().nodes.length).toBe(42);
    expect(tree().source).toBe(parent.__data__);
    expect(parent.__data__).not.toHaveProperty("x");
  } finally { model.dispose(); }
});

it("binds all original characters and their links", () => {
  vi.useFakeTimers();
  const model = Behavon.createModel(Original, "force");
  try {
    const frame = Behavon.getSnapshot(model.view)();
    if (frame?.kind !== "force") throw Error("Missing graph");
    expect(frame.nodes.length).toBe(77);
    expect(frame.links.length).toBe(254);
    const [first] = frame.nodes;
    expect(first!.__data__.id).toBe("Myriel");
    expect([...frame.links][0]!.__data__.target).toBe(first!.__data__);
    const x = first!.__data__.x;
    vi.advanceTimersByTime(32);
    expect(Behavon.getSnapshot(model.view)()).toBe(frame);
    model.act("force-step");
    model.act("force-step");
    const next = Behavon.getSnapshot(model.view)();
    if (next?.kind !== "force") throw Error("Missing graph update");
    expect(next.tick).toBe(2);
    expect(next).not.toBe(frame);
    expect([...next.nodes][0]).toBe(first);
    expect(first!.__data__.x).not.toBe(x);
    expect([...next.links][0]!.__data__.target).toBe(first!.__data__);
    const person = first!.__data__;
    model.act({ person, x: 40, y: 60 });
    model.act("force-step");
    expect([person.x, person.y]).toEqual([40, 60]);
    model.act({ person, x: null, y: null });
    for (let i = 0; i < 300; i++) model.act("force-step");
    const stopped = Behavon.getSnapshot(model.view)();
    expect(stopped).toMatchObject({ running: false });
    expect(person.x).not.toBe(40);
    model.act("force-step");
    expect(Behavon.getSnapshot(model.view)()).toBe(stopped);
    model.act({ person, x: 0, y: 0 });
    expect(Behavon.getSnapshot(model.view)()).toMatchObject({ running: true });
  } finally { model.dispose(); }
});

it("publishes 20 rows, then one new sample per row without changing targets", () => {
  vi.useFakeTimers();
  const model = Behavon.createModel(Original, "horizon");
  try {
    const frame = Behavon.getSnapshot(model.view)()!;
    if (frame.kind !== "horizon") throw Error("Missing time series");
    const [first] = frame.rows;
    expect(frame.rows.length).toBe(20);
    expect(first!.__data__.length).toBe(964);
    const buffer = first!.__data__.buffer;
    const history = frame.history[0]!;
    expect(history).toBe(first!.__data__);
    const previous = history[1];
    vi.advanceTimersByTime(250);
    expect([...frame.rows][0]).toBe(first);
    expect(first!.__data__.length).toBe(1);
    expect(first!.__data__.buffer).toBe(buffer);
    expect(first!.__data__.byteOffset).toBe(963 * 8);
    expect(history[0]).toBe(previous);
    expect(history[963]).toBe(first!.__data__[0]);
    const next = Behavon.getSnapshot(model.view)()!;
    if (next.kind !== "horizon") throw Error("Missing time update");
    expect(next.history).toBe(frame.history);
    expect(next.time % next.period).toBe(0);
  } finally { model.dispose(); }
});
