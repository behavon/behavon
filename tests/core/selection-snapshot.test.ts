import Behavon, { type SelectionView } from "behavon";
import { expect, it } from "vitest";
import { inspectModelInstanceForTests } from "../../src/internal/model-inspection";

import { createInspectionCollector } from "behavon/inspector";

it("records publications without reading datum properties", () => {
  const collector = createInspectionCollector();
  const channel = Behavon.createId(Behavon.SnapshotType<SelectionView<{ value: number }>>());
  function Probe() {
    const tool = Behavon.useSelection<{ value: number }>();
    const [, publish] = Behavon.useSnapshot(channel);
    return { doc: tool.document, publish };
  }
  const model = Behavon.createModel(Probe, undefined);
  try {
    const { doc, publish } = inspectModelInstanceForTests(model).output as ReturnType<typeof Probe>;
    let reads = 0;
    const row = { get value() { reads++; return 1; } };
    const [node] = doc.selectAll().data([row]).join(e => e.append(() => ({})));
    publish(doc);
    publish(doc);
    expect(collector.getEvents(event => event.type === "snapshot-published")).toHaveLength(2);
    expect(() => JSON.stringify(collector.exportSession())).not.toThrow();
    expect(reads).toBe(0);
    expect([...Behavon.getSnapshot(channel)()!.selection][0]).toBe(node);
  } finally {
    collector.disconnect();
    model.dispose();
  }
});

const id = Behavon.createId({
  $: Behavon.SnapshotType<SelectionView<string>>(),
  child: Behavon.SnapshotType<SelectionView<string>>(),
});
function Owner() {
  const tool = Behavon.useSelection<string>();
  const [, publish] = Behavon.useSnapshot(id);
  return { doc: tool.document, publish };
}
function open() {
  const model = Behavon.createModel(Owner, undefined);
  return { model, ...inspectModelInstanceForTests(model).output as ReturnType<typeof Owner> };
}

it("publishes only fresh document shells on the addressed channel", () => {
  const { model, doc, publish } = open();
  const read = Behavon.getSnapshot(id);
  const seen: unknown[] = [];
  const off = Behavon.subscribe(id)(() => seen.push(read()));
  expect(read()).toBeUndefined();
  const [, b] = doc.selectAll().data(["a", "b"]).join(e => e.append(() => ({})));
  expect(seen).toHaveLength(0);
  publish(doc);
  const first = read()!;
  expect(first).not.toBe(doc);
  expect(first).toHaveProperty("selectAll", doc.selectAll);
  publish(prev => { expect(prev).toBe(first); return doc; });
  expect(read()).not.toBe(first);
  expect(read()!.selection).toBe(first.selection);
  expect(read()).toBe(seen[1]);
  publish(prev => prev);
  publish(id.child, doc);
  const child = Behavon.getSnapshot(id.child);
  const previous = child();
  publish(id.child, () => doc);
  expect(child()).not.toBe(previous);
  expect(seen).toHaveLength(2);
  doc.selectAll().data(["b", "c"], d => d).join(e => e.append(() => ({})));
  expect([...first.selection][0]).toBe(b);
  expect(seen).toHaveLength(2);
  const plain = { selection: doc.selection };
  publish(plain);
  publish(plain);
  expect(read()).toBe(plain);
  expect(seen).toHaveLength(3);
  off();
  model.dispose();
});

it("publishes live user objects without notifying on an edit alone", () => {
  const { model, doc, publish } = open();
  const read = Behavon.getSnapshot(id);
  const seen: string[] = [];
  const off = Behavon.subscribe(id)(() => seen.push([...read()!.selection][0].__data__));
  try {
    const node = { value: 10 };
    const rows = doc.selectAll().data(["A"]).join(e => e.append(() => node));
    publish(doc);
    const first = read()!;
    expect([...first.selection][0]).toBe(node);
    rows.data(["B"]).join(e => e.append(() => ({ value: 0 }))).property("value", 20);
    expect(seen).toEqual(["A"]);
    expect(node.value).toBe(20);
    expect(read()).toBe(first);
    publish(doc);
    expect(seen).toEqual(["A", "B"]);
    expect(read()).not.toBe(first);
    expect(read()!.selection).toBe(first.selection);
    expect([...read()!.selection][0]).toBe(node);
  } finally { off(); model.dispose(); }
});

it("preserves the document API, nested references and ownership on republication", () => {
  type Doc = import("behavon").SelectionTool<string>["document"];
  const channel = Behavon.createId({ $: Behavon.SnapshotType<Doc>(), child: Behavon.SnapshotType<Doc>() });
  function Producer() {
    const { document } = Behavon.useSelection<string>();
    const [, send] = Behavon.useSnapshot(channel);
    return { document, send };
  }
  const model = Behavon.createModel(Producer, undefined);
  const { document, send } = inspectModelInstanceForTests(model).output as ReturnType<typeof Producer>;
  const other = open();
  const read = Behavon.getSnapshot(channel);
  let notifications = 0;
  const off = Behavon.subscribe(channel)(() => notifications++);
  try {
    const rows = document.selectAll().data(["A", "B"], x => x).join(e => e.append(() => ({})));
    const cells = rows.selectAll().data(x => [x.toLowerCase()]).join(e => e.append(() => ({})));
    send(document);
    const first = read()!;
    expect(first).not.toBe(document);
    expect(Reflect.ownKeys(first)).toEqual(Reflect.ownKeys(document));
    expect(first.selection).toBe(document.selection);
    const parent = rows.nodes()[1];
    const saved = first.children(parent);
    expect(saved).toBe(document.children(parent));
    expect(saved[0]).toBe(cells.nodes()[1]);
    expect([...first.selectAll().selectAll()][1]).toBe([...cells][1]);
    expect(() => other.publish(first)).toThrow(/another Model/);
    send(first);
    expect(read()).not.toBe(first);
    send(channel.child, () => first);
    const child = Behavon.getSnapshot(channel.child)()!;
    expect(child).not.toBe(first);
    expect([...child.selectAll()][1]).toBe([...rows][1]);
    expect(child.children(parent)).toBe(saved);
    rows.filter(function () { return this === parent; }).selectAll()
      .data(["b", "c"]).join(e => e.append(() => ({})));
    expect(saved.map(cell => cell.__data__)).toEqual(["b", "c"]);
    document.selectAll().data(["B", "C"], x => x).join(e => e.append(() => ({})));
    send(document);
    expect(notifications).toBe(3);
    expect(read()!.children(parent)).toBe(saved);
    expect([...read()!.selectAll()][0]).toBe([...rows][1]);
    expect([...read()!.selectAll().selectAll()][0]).toBe([...cells][1]);
  } finally { off(); other.model.dispose(); model.dispose(); }
});

it("isolates ownership and keeps the last view readable for a shared channel", () => {
  const a = open();
  const b = open();
  const read = Behavon.getSnapshot(id);
  a.doc.selectAll().data(["a"]).join(e => e.append(() => ({})));
  expect(() => b.publish(a.doc)).toThrow(/another Model/);
  a.publish(a.doc);
  a.model.dispose();
  expect([...read()!.selection][0].__data__).toBe("a");
  expect(() => a.doc.selectAll()).toThrow(/live Model/);
  b.publish(b.doc);
  expect(read()!.selection.length).toBe(0);
  b.model.dispose();
  const fresh = open();
  a.publish(a.doc);
  expect(Behavon.getSnapshot(id)()).toBeUndefined();
  fresh.model.dispose();
});

it("publishes only on explicit calls and preserves synchronous listener ordering", () => {
  const { model, doc, publish } = open();
  const pending = doc.selectAll().data(["a"]);
  const read = Behavon.getSnapshot(id);
  pending.join(e => {
    expect(read()).toBeUndefined();
    const added = e.append(() => ({}));
    publish(doc);
    expect([...read()!.selection][0]).toBe(added.node());
    return added;
  });
  const first: unknown[] = [];
  const second: unknown[] = [];
  const stop = Behavon.subscribe(id)(() => {
    first.push(read());
    if (first.length === 1) publish(doc);
  });
  const off = Behavon.subscribe(id)(() => second.push(read()));
  publish(doc);
  expect(first[0]).not.toBe(first[1]);
  expect(second).toHaveLength(2);
  expect(second[0]).toBe(first[1]);
  expect(second[1]).toBe(first[1]);
  off();
  stop();
  model.dispose();
});
