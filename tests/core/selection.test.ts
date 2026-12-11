import Behavon from "behavon";
import { expect, it } from "vitest";
import { inspectModelInstanceForTests } from "../../src/internal/model-inspection";

it("merges callback selections by position and preserves unreturned siblings", () => {
  const { model, document: doc } = table();
  const key = (s: string) => s;
  const original = doc.selectAll().data(["A", "B"]).join(e => e.append(() => ({})));
  const binding = original.data(["A", "B", "C"], key);
  const calls: string[][] = [];
  const result = binding.join(
    enter => enter.append(() => ({})).call(s => calls.push(s.data())),
    update => update.call(s => calls.push(s.data())).filter(d => d === "A"),
    exit => calls.push(exit.data()),
  );
  expect(calls).toEqual([["C"], ["A", "B"], []]);
  expect(result.data()).toEqual(["A", "C"]);
  expect(doc.selectAll().data()).toEqual(["A", "B", "C"]);
  const indices: number[] = [];
  result.each((_, i) => indices.push(i));
  expect(indices).toEqual([0, 2]);
  expect(result.nodes()[1]).toBe(doc.selectAll().nodes()[2]);
  const next = result.data(["A", "D", "C"]);
  expect(next.enter().data()).toEqual(["D"]);
  expect(next.join(e => e.append(() => ({}))).nodes()[2]).toBe(result.nodes()[1]);
  expect(doc.selectAll().data()).toEqual(["A", "B", "D", "C"]);
  model.dispose();
});

it("calls each phase once across groups and commits only requested removals", () => {
  const { model, document: doc } = table();
  const parents = doc.selectAll().data(["A", "B"]).join(e => e.append(() => ({})));
  const children = parents.selectAll().data([1, 2, 3]).join(e => e.append(() => ({})));
  const binding = children.data((_, i) => i ? [3, 5] : [1, 4], x => x);
  const calls: number[][] = [];
  const joined = binding.join(
    enter => enter.append(() => ({})).call(s => calls.push(s.data())),
    update => update.call(s => calls.push(s.data())),
    exit => {
      calls.push(exit.data());
      exit.filter(x => x === 2).remove();
    },
  );
  expect(calls).toEqual([[4, 5], [1, 3], [2, 3, 1, 2]]);
  expect(joined.data()).toEqual([1, 4, 3, 5]);
  expect(parents.selectAll().data()).toEqual([1, 3, 4, 1, 3, 5]);
  expect(() => parents.selectAll().data([]).join(e => e.append(() => ({})), undefined, exit => {
    exit.remove();
    throw Error("abort");
  })).toThrow("abort");
  expect(parents.selectAll().data()).toEqual([]);
  model.dispose();
});

it("uses the update return alone when either callback returns nothing", () => {
  const { model, document: doc } = table();
  const rows = doc.selectAll().data(["A"]).join(e => e.append(() => ({})));
  const kept = rows.data(["A", "B"]).join(enter => { expect(enter.size()).toBe(1); });
  expect(kept.data()).toEqual(["A"]);
  expect(doc.selectAll().data(["A", "B"]).join(e => e.append(() => ({})), () => {})).toBeUndefined();
  model.dispose();
});

it("orders and rebinds noncontiguous members without losing siblings", () => {
  const { model, document: doc } = table();
  const key = (s: string) => s;
  const rows = doc.selectAll().data(["a","b","c","d","e"]).join(e => e.append(() => ({})));
  const parts = rows.filter((_, i) => i % 2 === 1);
  const sorted = parts.sort((a, b) => b.localeCompare(a));
  expect(sorted.data()).toEqual(["d","b"]);
  expect(doc.selectAll().data()).toEqual(["a","d","b","c","e"]);
  rows.order();
  const next = doc.selectAll().filter(d => d === "b" || d === "d").data(["d","x"], key);
  expect(next.node()).toBe(rows.nodes()[3]);
  next.exit().remove();
  expect(next.order().join(e => e.append(() => ({}))).data()).toEqual(["d","x"]);
  expect(doc.selectAll().data()).toEqual(["a","c","d","e","x"]);
  model.dispose();
});

it("removes stored exit targets by identity even after reentry", () => {
  const { model, document: doc } = table();
  const key = (s: string) => s;
  const rows = doc.selectAll().data(["a","b","c","d"]).join(e => e.append(() => ({})));
  const binding = rows.data(["a","c","e"], key);
  const exits = binding.exit();
  const indices: number[] = [];
  exits.each((_, i) => indices.push(i));
  expect(indices).toEqual([1,3]);
  binding.join(e => e.append(() => ({})), undefined, () => {});
  expect(doc.selectAll().data()).toEqual(["a","b","c","d","e"]);
  const again = doc.selectAll().data(["a","b","c","e"], key);
  again.join(e => e.append(() => ({})), undefined, () => {});
  expect(doc.selectAll().nodes()[1]).toBe(rows.nodes()[1]);
  exits.remove();
  expect(doc.selectAll().size()).toBe(3);
  again.exit().remove().remove();
  expect(doc.selectAll().data()).toEqual(["a","c","e"]);
  model.dispose();
});

it("consumes iterables per parent and keeps bindings intact on iterator failure", () => {
  const { model, document: doc, select } = table();
  const rows = doc.selectAll().data(["a","b"]).join(e => e.append(() => ({})));
  rows.selectAll().data((_, i) => new Uint8Array([i,2])).join(e => e.append(() => ({})));
  const parts = rows.selectAll().filter(d => d === 1);
  expect(parts.call((s, count: number) => expect(s.size()).toBe(count), 1)).toBe(parts);
  expect(parts.data(function* (_, i) { yield i + 4; }).join(e => e.append(() => ({}))).data()).toEqual([4,5]);
  expect(rows.selectAll().data()).toEqual([0,2,4,5,2]);
  function* fail() { yield 9; throw Error("iterator"); }
  expect(() => rows.selectAll().data(fail())).toThrow("iterator");
  expect(rows.selectAll().data()).toEqual([0,2,4,5,2]);
  expect(select(new Float64Array()).empty()).toBe(true);
  model.dispose();
});

it("revokes a document that escapes a failed evaluation", () => {
  let escaped: import("behavon").SelectionTool<number>["document"] | undefined;
  function Invalid(): undefined {
    const tool = Behavon.useSelection<number>();
    // eslint-disable-next-line behavon-hooks/evaluation-purity -- probe a handle escaping failed construction
    escaped = tool.document;
    // eslint-disable-next-line behavon-hooks/evaluation-purity -- the edit must throw to fail this evaluation
    tool.document.selectAll().data([1]);
    return undefined;
  }
  expect(() => Behavon.createModel(Invalid, undefined)).toThrow(/outside Model evaluation/);
  expect(escaped).toBeDefined();
  expect(() => escaped!.selectAll()).toThrow(/live Model/);
});

function Table() {
  const tool = Behavon.useSelection<string, number>();
  const [revision, set] = Behavon.useState(0);
  const refresh = Behavon.useCallback(() => set(n => n + 1), [set]);
  return { tool, revision, refresh };
}

function table() {
  const model = Behavon.createModel(Table, undefined);
  const read = () => inspectModelInstanceForTests(model).output as ReturnType<typeof Table>;
  return { model, read, ...read().tool };
}

it("throws on empty selection reads but allows missing values on existing nodes", () => {
  const { model, document: doc } = table();
  const empty = doc.selectAll();
  expect(empty.node()).toBeNull();
  expect(() => empty.property("score")).toThrow(TypeError);
  expect(() => empty.datum()).toThrow(TypeError);
  expect(empty.property("score", 1)).toBe(empty);
  expect(empty.datum("A")).toBe(empty);
  const row = empty.data(["A"]).join(e => e.append(() => ({})));
  expect(row.property("score")).toBeUndefined();
  expect(row.datum(null).datum()).toBeUndefined();
  model.dispose();
});

it("distinguishes filtering before creation from filtering after creation", () => {
  const { model, createDocument } = table();
  const key = (d: string) => d;
  for (const before of [true, false]) {
    const doc = createDocument<string>();
    const created: string[] = [];
    const make = (d: string) => { created.push(d); return { id: d }; };
    const keep = (d: string) => d === "A";
    const result = doc.selectAll().data(["A", "B"], key).join(enter =>
      before ? enter.filter(keep).append(make) : enter.append(make).filter(keep));
    expect(result.data()).toEqual(["A"]);
    expect(created).toEqual(before ? ["A"] : ["A", "B"]);
    expect(doc.selectAll().data()).toEqual(created);
    expect(doc.selectAll().data(["A", "B"], key).enter().data()).toEqual(before ? ["B"] : []);
  }
  model.dispose();
});

it("retains user instances, prototypes, setters and unrelated fields across keyed replacement", () => {
  class Row {
    label = "stable";
    writes = 0;
    private raw = 0;
    get score() { return this.raw; }
    set score(value: number) { this.writes++; this.raw = Number(value); }
    selected?: boolean;
    text = "";
  }
  const { model, createDocument } = table();
  type Datum = { id: string; score: number };
  const doc = createDocument<Datum, Datum, Row>();
  const raw = new Row();
  const input = Object.freeze({ id: "a", score: 10 });
  const key = (d: Datum) => d.id;
  const first = doc.selectAll().data([input], key).join(e => e.append(() => raw));
  expect(first.node()).toBe(raw);
  expect(first.datum()).toBe(input);
  first.property("score", d => d.score).property("selected", false);
  expect(first.property("selected")).toBe(false);
  const next = { id: "a", score: 20 };
  const kept = doc.selectAll().data([next], key).join(e => e.append(() => new Row()));
  kept.property("score", function (d, i, group) {
    expect(group[i]).toBe(this);
    expect(this).toBe(raw);
    return d.score;
  }).each(function (d, i, group) {
    expect(group[i]).toBe(this);
    expect(d).toBe(next);
    this.text = String(this.score);
  });
  expect(kept.node()).toBe(raw);
  expect(kept.datum()).toBe(next);
  expect(raw).toMatchObject({ label: "stable", writes: 2, score: 20, text: "20" });
  kept.property("selected", null);
  expect(Object.hasOwn(raw, "selected")).toBe(false);
  kept.datum(input);
  expect(kept.node()!.__data__).toBe(input);
  model.dispose();
});

it("preserves earlier inserts and key replacements on throw and supports retry", () => {
  const { model, document: doc } = table();
  const key = (d: string) => d;
  expect(() => doc.selectAll().data(["A", "B"], key).join(e => e.append(d => {
    if (d === "B") throw Error("second");
    return {};
  }))).toThrow("second");
  expect(doc.selectAll().data()).toEqual(["A"]);
  const first = doc.selectAll().node();
  const retry = doc.selectAll().data(["A", "B"], key);
  expect(retry.enter().data()).toEqual(["B"]);
  expect(retry.join(e => e.append(() => ({}))).node()).toBe(first);
  expect(() => doc.selectAll().data(["X", "Y"], (d, i) => {
    if (d === "Y") throw Error("second key");
    return i;
  })).toThrow("second key");
  expect(doc.selectAll().data()).toEqual(["X", "B"]);
  model.dispose();
});

it("keeps independent selections reusable and supports nested joins in each", () => {
  const { model, document: doc } = table();
  const rows = doc.selectAll().data(["A", "B"]).join(e => e.append(() => ({})));
  const a = rows.filter(d => d === "A"), b = rows.filter(d => d === "B");
  a.data(["X"]).join(e => e.append(() => ({})));
  b.data(["Y"]).join(e => e.append(() => ({})));
  expect(doc.selectAll().data()).toEqual(["X", "Y"]);
  rows.each(function (d, i, group) {
    expect(this).toBe(group[i]);
    const parent = this;
    rows.filter(v => v === d).selectAll().data(function (value, index, parents) {
      expect(this).toBe(parent);
      expect(parents[index]).toBe(this);
      expect(value).toBe(d);
      return [i];
    }).join(e => e.append(() => ({})));
  });
  expect(doc.size).toBe(4);
  const [x, y] = rows;
  const [u, v] = rows.selectAll();
  expect([...doc.values()]).toEqual([x, u, y, v]);
  expect(doc.parent(u)).toBe(x);
  expect(doc.children(y)[0]).toBe(v);
  model.dispose();
});

it("coerces keys with the default primitive hint on both passes", () => {
  const { model, document: doc } = table();
  const hints: string[] = [];
  const key = (d: string) => ({
    [Symbol.toPrimitive](hint: string) { hints.push(hint); return d; },
  });
  const rows = doc.selectAll().data(["A"], key).join(e => e.append(() => ({})));
  expect(rows.data(["A"], key).node()).toBe(rows.node());
  expect(hints).toEqual(["default", "default", "default"]);
  expect(() => rows.data([], () => Symbol("old"))).toThrow(TypeError);
  expect(() => rows.filter(() => false).data(["B"], () => Symbol("new"))).toThrow(TypeError);
  model.dispose();
});

it("passes the old node group, the original data list and sparse creation positions", () => {
  const { model, document: doc } = table();
  const old = doc.selectAll().data(["A", "B"]).join(e => e.append(() => ({})));
  const input = ["C", "B", "D"];
  const calls: string[] = [];
  const bound = old.data(input, function (d, i, group) {
    calls.push(d);
    if (group === input) {
      expect(this).toBe(doc);
      expect(group[i]).toBe(d);
    } else {
      expect(group[i]).toBe(this);
      expect(this).toBe(old.nodes()[i]);
    }
    return d;
  });
  expect(calls).toEqual(["A", "B", "C", "B", "D"]);
  const created: number[] = [];
  const enter = bound.enter().append(function (d, i, group) {
    expect(group[i]).toBe(this);
    expect(group).toHaveLength(3);
    expect(group[1]).toBeUndefined();
    expect(this.__data__).toBe(d);
    created.push(i);
    return {};
  });
  bound.exit().remove();
  const merged = enter.merge(bound).order();
  expect(merged.selection()).toBe(merged);
  expect(created).toEqual([0, 2]);
  expect(merged.nodes()[1]).toBe(old.nodes()[1]);
  expect(doc.selectAll().data()).toEqual(input);
  model.dispose();
});

it("moves the same child between parents and rejects cycles before detaching", () => {
  const { model, createDocument } = table();
  const doc = createDocument<string>();
  const rows = doc.selectAll().data(["A", "B"]).join(e => e.append(() => ({})));
  const [a, b] = rows.nodes();
  const child = rows.filter(d => d === "A").append(() => ({ flag: false }));
  const node = child.node()!;
  rows.filter(d => d === "B").append(() => node);
  expect(doc.children(a)).toHaveLength(0);
  expect(doc.children(b)[0]).toBe(node);
  expect(doc.parent(node)).toBe(b);
  expect(node.__data__).toBe("B");
  expect(() => child.append(() => b)).toThrow(/ancestor/);
  expect([...doc.values()]).toEqual([a, b, node]);
  expect(doc.parent(node)).toBe(b);
  expect(Reflect.set(doc.children(b), "0", a)).toBe(false);
  expect(doc.children(b)[0]).toBe(node);
  model.dispose();
});

it("reorders, inserts, clones and removes actual user objects", () => {
  const { model, createDocument } = table();
  class Row {
    constructor(readonly label: string) {}
    cloneNode(deep: boolean): Row { return new Row(this.label + String(deep)); }
  }
  const doc = createDocument<string, string, Row>();
  const rows = doc.selectAll().data(["A", "B", "C"]).join(e => e.append(d => new Row(d)));
  const b = rows.filter(d => d === "B");
  b.raise();
  expect(doc.selectAll().data()).toEqual(["A", "C", "B"]);
  b.lower();
  expect(doc.selectAll().data()).toEqual(["B", "A", "C"]);
  const clone = b.clone(true);
  expect(clone.node()).not.toBe(b.node());
  expect(clone.node()!.label).toBe("Btrue");
  expect(doc.selectAll().data()).toEqual(["B", "B", "A", "C"]);
  clone.remove();
  const last = b.append(() => new Row("last")).node()!;
  const first = b.insert(() => new Row("first"), () => last).node()!;
  expect(doc.children(b.node()!)).toEqual([first, last]);
  expect(b.selectChild().node()).toBe(first);
  expect(b.selectChildren(n => n === last).nodes()).toEqual([last]);
  expect(b.select(() => first).node()).toBe(first);
  expect(b.selectAll(() => [last, first]).nodes()).toEqual([last, first]);
  model.dispose();
});

it("keeps identity by key across evaluation and distinguishes index binding", async () => {
  const { model, read, document: doc, createDocument, select } = table();
  const key = (s: string) => s;
  const before = read();
  const empty = doc.selectAll().data([]);
  expect([...empty.join(e => e.append(() => ({})))]).toEqual([]);
  const initial = doc.selectAll().data(["A", "C"], key).join(e => e.append(() => ({})));
  const [a, c] = initial;
  before.refresh();
  await Promise.resolve();
  expect(read().revision).toBe(1);
  expect(read().tool).toBe(before.tool);
  const inserted = [...doc.selectAll().data(["X", "A", "B", "C", "D"], key).join(e => e.append(() => ({})))];
  expect(inserted[1]).toBe(a);
  expect(inserted[3]).toBe(c);
  const reversed = doc.selectAll().data(["C", "A"], key);
  expect([...reversed.exit()].map(n => n.__data__)).toEqual(["X", "B", "D"]);
  expect([...reversed.join(e => e.append(() => ({})))][0]).toBe(c);
  const index = doc.selectAll().data(["A", "C"]);
  expect(c.__data__).toBe("A");
  expect([...index.join(e => e.append(() => ({})))][0]).toBe(c);
  expect([...createDocument<string>().selectAll().data(["A"]).join(e => e.append(() => ({})))][0]).not.toBe(c);
  const external = select(["virtual"]);
  const [virtual] = external;
  expect(virtual.__data__).toBe("virtual");
  expect([...external.data(["moved"]).join(e => e.append(() => ({})))][0]).toBe(virtual);
  expect(virtual.__data__).toBe("moved");
  expect(doc.selection.length).toBe(2);
  doc.selectAll().data([]).join(e => e.append(() => ({})));
  expect(doc.selection.length).toBe(0);
  expect([...initial][0]).toBe(a);
  expect([...doc.selectAll().data(["C"]).join(e => e.append(() => ({})))][0]).not.toBe(a);
  model.dispose();
  expect(() => doc.selectAll()).toThrow(/live Model/);
  expect(() => initial.each(() => {})).toThrow(/live Model/);
});

it("consumes the first duplicate per group and separates retained exits", () => {
  const { model, createDocument } = table();
  const doc = createDocument<{ id: number | string }>();
  const key = (row: { id: number | string }) => row.id;
  const [a, b] = doc.selectAll().data([{ id: 1 }, { id: "1" }], key).join(e => e.append(() => ({})));
  const next = Object.freeze([{ id: "1" }, { id: 1 }]);
  const binding = doc.selectAll().data(next, key);
  expect(binding.enter().data()).toEqual([next[1]]);
  expect([...binding][0]).toBe(a);
  expect(a.__data__).toBe(next[0]);
  expect([...binding.exit()][0]).toBe(b);
  const calls: string[] = [];
  const result = binding.join(
    enter => enter.append(() => ({})).call(() => calls.push("enter")),
    update => update.call(() => calls.push("update")),
    () => calls.push("exit"),
  );
  expect(calls).toEqual(["enter", "update", "exit"]);
  expect([...result]).toHaveLength(2);
  expect([...doc.selection][1]).toBe(b);
  expect(binding.enter().data()).toEqual([next[1]]);
  expect(binding.nodes()).toEqual([a]);
  model.dispose();
});

it("rebinds joined members by key without matching or removing retained exits", () => {
  const { model, document: doc } = table();
  const key = (x: string) => x;
  const initial = doc.selectAll().data(["A", "B"], key).join(e => e.append(() => ({})));
  const [a, b] = initial;
  const active = initial.data(["B", "C"], key).join(e => e.append(() => ({})), undefined, () => {});
  expect(active.each(() => {})).toBe(active);
  expect([...active][0]).toBe(b);
  const pending = active.data(["C", "A"], key);
  expect(pending.enter().data()).toEqual(["A"]);
  expect([...pending.exit()]).toEqual([b]);
  const next = pending.join(e => e.append(() => ({})));
  expect([...next][0]).toBe([...active][1]);
  expect([...next][1]).not.toBe(a);
  expect([...doc.selection][0]).toBe(a);
  const empty = next.data([]).join(e => e.append(() => ({})));
  expect([...empty]).toHaveLength(0);
  const fresh = empty.data(["Z"]).join(e => e.append(() => ({})));
  expect([...fresh][0]).not.toBe(a);
  expect([...doc.selection][0]).toBe(a);
  expect(a.__data__).toBe("A");
  expect(next.data([]).exit().nodes()).toEqual(next.nodes());
  model.dispose();
});

it("chains child data per parent with independent group lengths and index matching", () => {
  const { model, document: doc } = table();
  const rows = doc.selectAll().data(["A", "BB"]).join(e => e.append(() => ({})));
  const cells = rows.selectAll().data([1, 2]).join(e => e.append(() => ({})));
  const old = [...cells];
  const active = cells.data((_, i) => i ? [] : [3]).join(e => e.append(() => ({})), undefined, () => {});
  const calls: string[] = [];
  const next = active.each(() => {}).data((name, i) => [name.length, i]).join(
    enter => enter.append(() => ({})).each(d => calls.push("+" + d)),
    update => update.each(d => calls.push("=" + d)),
    exit => expect(exit.empty()).toBe(true),
  );
  expect(calls).toEqual(["+0", "+2", "+1", "=1"]);
  expect([...next][0]).toBe(old[0]);
  expect([...next][1]).not.toBe(old[1]);
  expect([...rows.selectAll()].map(n => n.__data__)).toEqual([1, 2, 0, 1, 2, 2, 1]);
  model.dispose();
});

it("binds nested cells per parent and preserves unaffected targets", () => {
  const { model, document: doc } = table();
  const rows = doc.selectAll().data(["left", "right"]).join(e => e.append(() => ({})));
  const [left, right] = rows;
  const cells = rows.selectAll().data((name, i) => [name.length, i], n => n).join(e => e.append(() => ({})));
  const firstRight = [...cells][2];
  doc.selectAll().selectAll().data(name => name === "left" ? [] : [5], n => n).join(e => e.append(() => ({})));
  expect(doc.children(left).length).toBe(0);
  expect([...doc.children(right)][0]).toBe(firstRight);
  expect([...rows.selectAll()]).toEqual([firstRight]);
  model.dispose();
});

it("reselects current children through a retained parent before and after join", () => {
  const { model, document: doc } = table();
  const rows = doc.selectAll().data(["A"]).join(e => e.append(() => ({})));
  const selected = doc.selectAll();
  const empty = rows.selectAll();
  const pending = empty.data([1]);
  expect([...rows.selectAll()]).toEqual([]);
  const [cell] = pending.join(e => e.append(() => ({})));
  expect([...empty]).toEqual([]);
  expect([...selected.selectAll()][0]).toBe(cell);
  rows.selectAll().data([2]).join(e => e.append(() => ({})));
  expect([...rows.selectAll()][0]).toBe(cell);
  expect(cell.__data__).toBe(2);
  expect(pending.enter().data()).toEqual([1]);
  empty.data([3]).join(e => e.append(() => ({})));
  expect(rows.selectAll().data()).toEqual([2, 3]);
  model.dispose();
});

it("keeps descendants accessible through removed parents", () => {
  const { model, document: doc } = table();
  const rows = doc.selectAll().data(["A"]).join(e => e.append(() => ({})));
  const cells = rows.selectAll().data([1]).join(e => e.append(() => ({})));
  const deep = cells.selectAll().data([2]).join(e => e.append(() => ({})));
  const removal = doc.selectAll().data([]);
  expect(() => removal.join(e => e.append(() => ({})), undefined, () => { throw Error("cancel"); })).toThrow("cancel");
  removal.join(e => e.append(() => ({})), undefined, () => {});
  expect([...rows.selectAll()][0]).toBe([...cells][0]);
  expect([...cells.selectAll()][0]).toBe([...deep][0]);
  doc.selectAll().data([]).join(e => e.append(() => ({})));
  doc.selectAll().data(["A"]).join(e => e.append(() => ({})));
  expect(doc.selectAll().selectAll().empty()).toBe(true);
  expect(rows.selectAll().nodes()).toEqual(cells.nodes());
  expect(cells.selectAll().nodes()).toEqual(deep.nodes());
  expect(deep.selectAll().empty()).toBe(true);
  model.dispose();
});

it("accepts sparse and array-like inputs and recovers from key errors", () => {
  const { model, document: doc } = table();
  doc.selectAll().data(["a", "b"]).join(e => e.append(() => ({})));
  expect(doc.selectAll().data(new Array<string>(1)).data()).toEqual([undefined]);
  expect(doc.selectAll().data({0:"a", 1:"b", length:2}).data()).toEqual(["a","b"]);
  expect(() => doc.selectAll().data(["c"], (d, i) => {
    if (i === 1) throw new Error("bad key");
    return d;
  })).toThrow("bad key");
  const pending = doc.selectAll().data(["x", "y", "z"]);
  expect([...doc.selection].map(node => node.__data__)).toEqual(["x", "y"]);
  expect([...pending.join(e => e.append(() => ({})))]).toHaveLength(3);
  model.dispose();
});

// REVIEW-165 and REVIEW-166: the tests below pin the results that the faster index reads and
// the faster order() must keep.
interface Tagged { id: string; __data__?: unknown }
type Loose = {
  selectAll(test?: (this: Tagged, d: unknown, i: number) => boolean): LooseSelection;
  children(node?: object): readonly Tagged[];
};
type LooseSelection = {
  data(): unknown[];
  data(rows: unknown, key?: (d: unknown) => unknown): LooseSelection;
  join(enter: (e: LooseSelection) => LooseSelection): LooseSelection;
  append(make: (this: unknown, d: unknown, i: number) => object): LooseSelection;
  select(pick: (this: Tagged, d: unknown, i: number) => object | null): LooseSelection;
  selectAll(): LooseSelection;
  filter(test: (this: Tagged, d: unknown, i: number) => boolean): LooseSelection;
  sort(compare?: (a: never, b: never) => number): LooseSelection;
  order(): LooseSelection;
  raise(): LooseSelection;
  lower(): LooseSelection;
  remove(): LooseSelection;
  nodes(): Tagged[];
};
function looseTable() {
  const made = table();
  return { model: made.model, doc: made.createDocument() as unknown as Loose };
}
function seeded(seed: number) {
  let state = seed;
  return (bound: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % bound;
  };
}

it("reads children by descending index, findLast, and reduceRight in the same order as iteration", () => {
  const { model, doc } = looseTable();
  const rows = doc.selectAll().data(Array.from({ length: 9 }, (_, i) => i)).join(e => e.append((d) => ({ id: `n${String(d)}` })));
  const view = doc.children();
  const check = () => {
    const forward = [...view];
    const reversed = forward.slice().reverse();
    const byIndex: Tagged[] = [];
    for (let i = view.length - 1; i >= 0; i--) byIndex.push(view[i]);
    expect(byIndex).toEqual(reversed);
    byIndex.forEach((node, i) => expect(node).toBe(reversed[i]));
    expect(view.reduceRight<Tagged[]>((all, node) => (all.push(node), all), [])).toEqual(reversed);
    const visited: Tagged[] = [];
    expect(view.findLast((node) => (visited.push(node), false))).toBeUndefined();
    expect(visited).toEqual(reversed);
    expect(view.findLast((node) => node === forward[0])).toBe(forward[0]);
    expect(view.at(-1)).toBe(forward[forward.length - 1]);
    expect(view[view.length]).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(view, String(view.length - 1))?.value).toBe(forward[forward.length - 1]);
    expect(Object.getOwnPropertyDescriptor(view, "0")?.value).toBe(forward[0]);
  };
  check();
  expect(view[8]).toBe(rows.nodes()[8]);
  rows.filter((_, i) => i === 2).raise();
  expect(view.map(node => node.id)).toEqual(["n0", "n1", "n3", "n4", "n5", "n6", "n7", "n8", "n2"]);
  check();
  expect(view[7].id).toBe("n8");
  rows.filter((_, i) => i === 8 || i === 0).remove();
  expect(view.length).toBe(7);
  expect(view[6].id).toBe("n2");
  expect(view[0].id).toBe("n1");
  check();
  rows.filter((_, i) => i === 5).lower();
  expect(view[3].id).toBe("n4");
  check();
  expect(doc.children()).toBe(view);
  model.dispose();
});

it("returns the iterated child for random index reads between relinks", () => {
  const random = seeded(165);
  for (let round = 0; round < 60; round++) {
    const { model, doc } = looseTable();
    const size = 1 + random(12);
    const rows = doc.selectAll().data(Array.from({ length: size }, (_, i) => i)).join(e => e.append((d) => ({ id: `n${String(d)}` })));
    const view = doc.children();
    for (let step = 0; step < 80; step++) {
      const action = random(10);
      const pick = random(size);
      if (action === 0) rows.filter((_, i) => i === pick).raise();
      else if (action === 1) rows.filter((_, i) => i === pick).lower();
      else if (action === 2 && view.length > 1) rows.filter((_, i) => i === pick).remove();
      else if (view.length > 0) {
        const expected = [...view];
        const index = random(view.length);
        expect(view[index]).toBe(expected[index]);
        // A second read moves the cursor either way from the first.
        const other = random(view.length);
        expect(view[other]).toBe(expected[other]);
        expect(String(index) in view).toBe(true);
      }
      expect(view.length).toBe([...view].length);
    }
    model.dispose();
  }
});

it("sorts into an interleaved order and keeps unselected siblings in place", () => {
  for (const n of [1, 2, 3, 8, 9, 400, 401]) {
    const { model, doc } = looseTable();
    const half = Math.ceil(n / 2);
    const rank = (d: number) => (d < half ? d * 2 : (d - half) * 2 + 1);
    const rows = doc.selectAll().data(Array.from({ length: n }, (_, i) => i)).join(e => e.append(() => ({})));
    const target = Array.from({ length: n }, (_, i) => i).sort((a, b) => rank(a) - rank(b));
    if (n >= 4) expect(target.slice(0, 4)).toEqual([0, half, 1, half + 1]);
    const sorted = rows.sort((a: number, b: number) => rank(a) - rank(b));
    expect(sorted.data()).toEqual(target);
    expect(doc.selectAll().data()).toEqual(target);
    expect(doc.children().map(node => node.__data__)).toEqual(target);
    rows.order();
    expect(doc.selectAll().data()).toEqual(Array.from({ length: n }, (_, i) => i));
    // Only the odd positions are sorted: the even positions must not move.
    const odd = rows.filter((_, i) => i % 2 === 1);
    const oddData = odd.data() as number[];
    const oddHalf = Math.ceil(oddData.length / 2);
    const oddRank = new Map(oddData.map((d, i) => [d, i < oddHalf ? i * 2 : (i - oddHalf) * 2 + 1]));
    const oddTarget = oddData.slice().sort((a, b) => oddRank.get(a)! - oddRank.get(b)!);
    expect(odd.sort((a: number, b: number) => oddRank.get(a)! - oddRank.get(b)!).data()).toEqual(oddTarget);
    const after = doc.selectAll().data() as number[];
    expect(after.filter(d => d % 2 === 1)).toEqual(oddTarget);
    expect(after.filter(d => d % 2 === 0)).toEqual(Array.from({ length: Math.ceil(n / 2) }, (_, i) => i * 2));
    expect(after.slice().sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
    if (n >= 2) expect(after[0]).toBe(0);
    model.dispose();
  }
});

it("orders random groups exactly as the neighbour-walking order did", () => {
  // Reference: unlink, place, and the order() loop as they were before REVIEW-166, on mirror links.
  interface Mirror { id: string; parent?: Mirror; prev?: Mirror; next?: Mirror; first?: Mirror; last?: Mirror; length: number }
  function unlinkMirror(link: Mirror) {
    const { parent, prev, next } = link;
    if (!parent) return;
    if (prev) prev.next = next;
    else parent.first = next;
    if (next) next.prev = prev;
    else parent.last = prev;
    parent.length--;
    link.parent = link.next = link.prev = undefined;
  }
  function placeMirror(parent: Mirror, node: Mirror, before?: Mirror) {
    if (before && before.parent !== parent) throw new Error("Reference is not a child");
    if (before === node) return;
    unlinkMirror(node);
    const prev = before ? before.prev : parent.last;
    if (prev) prev.next = node;
    else parent.first = node;
    if (before) before.prev = node;
    else parent.last = node;
    node.prev = prev;
    node.next = before;
    node.parent = parent;
    parent.length++;
  }
  function orderMirror(group: (Mirror | undefined)[]) {
    let next: Mirror | undefined;
    let steps = 0;
    for (let i = group.length - 1; i >= 0; i--) {
      const current = group[i];
      if (!current) continue;
      if (next?.parent && current !== next && current.next !== next) {
        let left = next.prev, right = next.next;
        while (left && right && left !== current && right !== current && current.parent === next.parent) {
          left = left.prev;
          right = right.next;
          steps++;
        }
        if (current.parent !== next.parent || right === current || !left) {
          placeMirror(next.parent, current, next);
        }
      }
      next = current;
    }
    return steps;
  }
  const listOf = (parent: Mirror) => {
    const ids: string[] = [];
    for (let link = parent.first; link; link = link.next) ids.push(link.id);
    return ids;
  };

  const random = seeded(166);
  let numberedRounds = 0;
  for (let round = 0; round < 140; round++) {
    const { model, doc } = looseTable();
    // Shapes: a few parents with few children, or one parent with hundreds of children and a long
    // group (the walk budget of 32 x length + 64 steps is only passed by long groups).
    const big = round % 4 === 0;
    const parentCount = big ? 1 : 1 + random(3);
    const staged = round % 8 === 4;
    const sizes = Array.from({ length: parentCount }, () => (staged ? 500 : big ? 300 + random(200) : random(9)));
    const parents = doc.selectAll().data(sizes.map((_, p) => p)).join(e => e.append((d) => ({ id: `p${String(d)}` })));
    parents.selectAll().data((p: number) => Array.from({ length: sizes[p] }, (_, c) => c))
      .join(e => e.append(function (this: unknown, d) { return { id: `c${String(d)}` }; }));
    const parentNodes = parents.nodes();
    const pool: Tagged[] = [];
    parentNodes.forEach((parent, p) => {
      [...doc.children(parent)].forEach((child, c) => {
        child.id = `p${p}c${c}`;
        pool.push(child);
      });
    });
    if (pool.length === 0) { model.dispose(); continue; }
    // Detach a few nodes: a detached `current` is placed, a detached `next` is skipped.
    const detached = new Set<Tagged>();
    if (!big && random(3) === 0) {
      const victim = pool[random(pool.length)];
      detached.add(victim);
      doc.selectAll().selectAll().filter(function () { return this === victim; }).remove();
    }
    // The group: picks with repeats, holes, and nodes of several parents; or a permutation.
    let picks: (Tagged | null)[];
    const shape = random(4);
    if (staged) {
      // order() reads the group from its end. The end interleaves the last 440 children, which
      // passes the budget and numbers the parent. The start then repeats picks among the first 60
      // children, which are numbered and stay unplaced while they already precede the next node:
      // `z, x, z` reaches a node whose number equals that of the node placed just before it.
      const hot = pool.slice(60), cold = pool.slice(0, 60);
      const repeats: Tagged[] = [];
      for (let i = 0; i < 90; i++) {
        // Neighbours in the original order, so that numbers one apart are compared.
        const at = random(cold.length - 6);
        const z = cold[at + random(6)], x = cold[at + random(6)];
        if (random(3) === 0) repeats.push(z, x, z);
        else repeats.push(z);
      }
      // Many repeats among five nodes: a placed node is reached again with every kind of neighbour.
      for (let i = 0; i < 60; i++) repeats.push(cold[random(5)]);
      for (let i = 0; i < 40; i++) repeats.unshift(cold[random(8)]);
      picks = [...repeats, ...hot.map((_, i) => hot[i % 2 === 0 ? i / 2 : 220 + (i - 1) / 2])];
    } else if (big && shape <= 1) {
      const half = Math.ceil(pool.length / 2);
      picks = pool.map((_, i) => pool[i % 2 === 0 ? i / 2 : half + (i - 1) / 2] ?? null);
    } else if (shape === 2) {
      picks = pool.slice();
      for (let i = picks.length - 1; i > 0; i--) {
        const j = random(i + 1);
        [picks[i], picks[j]] = [picks[j], picks[i]];
      }
    } else {
      const count = big ? 2500 + random(1500) : random(24);
      picks = Array.from({ length: count }, () => (random(8) === 0 ? null : pool[random(pool.length)]));
    }

    const root: Mirror = { id: "root", length: 0 };
    const mirrors = new Map<object, Mirror>();
    const mirrorParents: Mirror[] = [];
    parentNodes.forEach((parent) => {
      const mirror: Mirror = { id: parent.id, length: 0 };
      mirrorParents.push(mirror);
      placeMirror(root, mirror);
      for (const child of doc.children(parent)) {
        const link: Mirror = { id: child.id, length: 0 };
        mirrors.set(child, link);
        placeMirror(mirror, link);
      }
    });
    for (const node of detached) mirrors.set(node, { id: node.id, length: 0 });

    // One picker child per pick; select() maps each picker to its pick and keeps the holes.
    const pickerHome = doc.selectAll().data([...sizes.map((_, p) => p), "picker"], d => d)
      .join(e => e.append(() => ({ id: "picker" }))).filter(d => d === "picker");
    const pickers = pickerHome.selectAll().data(picks.map((_, i) => i)).join(e => e.append(() => ({ id: "pick" })));
    const group = pickers.select((d) => picks[d as number]);
    expect(group.nodes()).toEqual(picks.filter(Boolean));

    // The reference walks the same steps as order() until order() numbers the parent.
    const steps = orderMirror(picks.map(pick => (pick ? mirrors.get(pick) : undefined)));
    expect(group.order()).toBe(group);

    parentNodes.forEach((parent, p) => {
      expect(doc.children(parent).map(node => node.id)).toEqual(listOf(mirrorParents[p]));
      expect(doc.children(parent).length).toBe(mirrorParents[p].length);
      const view = doc.children(parent);
      for (let i = view.length - 1; i >= 0; i -= 1 + random(3)) expect(view[i]).toBe([...view][i]);
    });
    expect(doc.children().map(node => node.id)).toEqual([...parentNodes.map(node => node.id), "picker"]);
    if (big && steps > sizes[0] * 32 + 64) numberedRounds++;
    model.dispose();
  }
  // Some rounds must have gone past the walk budget, so the numbered comparison was compared too.
  expect(numberedRounds).toBeGreaterThanOrEqual(10);
});

it("leaves a sibling in place when order() compares it with nodes it placed after numbering the parent", () => {
  // The rule order() applies, on plain arrays: from the end of the group, a node that is not already
  // before the following group node under the same parent moves to just before that node.
  const applyOrder = (lists: Tagged[][], group: Tagged[]) => {
    const home = (node: Tagged) => lists.find(list => list.includes(node));
    for (let i = group.length - 2; i >= 0; i--) {
      const current = group[i], next = group[i + 1];
      const to = home(next), from = home(current);
      if (!to || current === next) continue;
      if (from === to && from.indexOf(current) < to.indexOf(next)) continue;
      from?.splice(from.indexOf(current), 1);
      to.splice(to.indexOf(next), 0, current);
    }
  };
  // `first` and `second` are placed, in that order, before the child at index 12. The child at
  // index 10 is then compared with `second`: it is two children before the position both took, so
  // it stays where it is, with the child at index 11 still between it and the placed nodes.
  for (const source of ["later siblings", "another parent", "detached"] as const) {
    const { model, doc } = looseTable();
    const parents = doc.selectAll().data([0, 1]).join(e => e.append((d) => ({ id: `p${String(d)}` })));
    parents.selectAll().data((p: number) => Array.from({ length: p === 0 ? 500 : 2 }, (_, c) => c))
      .join(e => e.append(() => ({ id: "" })));
    const [wide, small] = parents.nodes();
    const a = [...doc.children(wide)], b = [...doc.children(small)];
    a.forEach((node, i) => { node.id = `a${i}`; });
    b.forEach((node, i) => { node.id = `b${i}`; });
    if (source === "detached") parents.selectAll().filter(function () { return b.includes(this); }).remove();
    const [second, first] = source === "later siblings" ? [a[30], a[31]] : [b[1], b[0]];
    // order() reads the group from its end. The end interleaves the last 440 children of the wide
    // parent, which takes more steps than the walk budget of 32 x 500 + 64 and numbers that parent.
    const hot = a.slice(60);
    const picks = [a[10], second, first, a[12], ...hot.map((_, i) => hot[i % 2 === 0 ? i / 2 : 220 + (i - 1) / 2])];
    const group = (parents.filter((_, i) => i === 0) as unknown as { selectAll(pick: () => Tagged[]): LooseSelection })
      .selectAll(() => picks);
    expect(group.nodes()).toEqual(picks);

    const lists = [a.slice(), source === "detached" ? [] : b.slice()];
    applyOrder(lists, picks);
    expect(group.order()).toBe(group);

    const ids = doc.children(wide).map(node => node.id);
    expect(ids.slice(9, 16)).toEqual(["a9", "a10", "a11", second.id, first.id, "a12", "a13"]);
    expect(ids).toEqual(lists[0].map(node => node.id));
    expect(doc.children(small).map(node => node.id)).toEqual(lists[1].map(node => node.id));
    expect(ids).toHaveLength(source === "later siblings" ? 500 : 502);
    model.dispose();
  }
});
