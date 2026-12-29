import { dimensionTool } from "../../src/internal/dimension";
import { fakeGpu } from "./dimension-gpu-fixture";
import Behavon from "behavon";
import { expect, it, vi } from "vitest";
import { inspectModelInstanceForTests } from "../../src/internal/model-inspection";

type Row = { id: number; group: string; value: number };
function Model() {
  const tool = Behavon.useSelection<Row>();
  return tool;
}
function setup() {
  const model = Behavon.createModel(Model, undefined);
  const tool = inspectModelInstanceForTests(model).output as ReturnType<typeof Model>;
  const group = tool.dimension(r => r.group);
  const value = tool.measure(r => r.value);
  return { model, tool, group, value };
}
const rows = [{ id: 1, group: "A", value: 10 }, { id: 2, group: "A", value: 20 }, { id: 3, group: "B", value: 30 }];

// REVIEW-189 changes 1–7: each change starts from the same baseline.
it("FEAT-073 keeps region/product totals, ratios, order and global targets across changes 1–7", async () => {
  type Sale = Row & { product: string; seq: number };
  function SalesModel() {
    const tool = Behavon.useSelection<Sale>();
    return tool;
  }
  const model = Behavon.createModel(SalesModel, undefined);
  const tool = inspectModelInstanceForTests(model).output as ReturnType<typeof SalesModel>;
  const region = tool.dimension(r => r.group), product = tool.dimension(r => r.product);
  const value = tool.measure(r => r.value), all = tool.dimension(() => "all");
  const base: Sale[] = [
    { id: 1, group: "서울", product: "A", value: 100, seq: 1 },
    { id: 2, group: "서울", product: "B", value: 200, seq: 2 },
    { id: 3, group: "부산", product: "A", value: 150, seq: 3 },
  ];
  const cases = [
    { input: base, total: 450, regions: [300, 150, undefined], products: [250, 200, undefined], run: [100, 300, 150] },
    { input: [{ ...base[0], value: 120 }, base[1], base[2]], total: 470, regions: [320, 150, undefined], products: [270, 200, undefined], run: [120, 320, 150] },
    { input: [base[0], { ...base[1], group: "부산" }, base[2]], total: 450, regions: [100, 350, undefined], products: [250, 200, undefined], run: [100, 200, 350] },
    { input: [{ ...base[0], seq: 3 }, base[1], base[2]], total: 450, regions: [300, 150, undefined], products: [250, 200, undefined], run: [200, 300, 150] },
    { input: [base[0], { id: 4, group: "서울", product: "C", value: 50, seq: 2 }, base[2]], total: 300, regions: [150, 150, undefined], products: [250, undefined, 50], run: [100, 150, 150] },
    { input: base, total: 450, regions: [300, 150, undefined], products: [250, 200, undefined], run: [100, 300, 150] },
    { input: base.slice(0, 2), total: 300, regions: [300, undefined, undefined], products: [100, 200, undefined], run: [100, 300] },
    { input: [...base, { id: 4, group: "대구", product: "B", value: 80, seq: 1 }], total: 530, regions: [300, 150, 80], products: [250, 280, undefined], run: [100, 80, 300, 150] },
  ];
  try {
    for (const [change, c] of cases.entries()) {
      const regions = tool.index(r => r.id, region, value), products = tool.index(r => r.id, product, value);
      for (const row of base) { regions.upsert(row); products.upsert(row); }
      const target = regions.get(2);
      for (const row of base) if (!c.input.some(r => r.id === row.id)) { regions.delete(row.id); products.delete(row.id); }
      for (const row of c.input) { regions.upsert(row); products.upsert(row); }
      expect(["서울", "부산", "대구"].map(g => regions.sum(g)), `change ${change}`).toEqual(c.regions);
      expect(["A", "B", "C"].map(g => products.sum(g))).toEqual(c.products);
      if (c.input.some(r => r.id === 2)) expect(regions.get(2)).toBe(target);
      const selected = tool.select([...c.input].sort((a, b) => a.seq - b.seq));
      const totals = (await tool.aggregate(selected, region, value)).groups;
      expect(["서울", "부산", "대구"].map(g => totals.get(g))).toEqual(c.regions);
      expect((await tool.aggregate(selected, all, value)).groups.get("all")).toBe(c.total);
      expect(tool.window(selected, region, value).map(r => r.running)).toEqual(c.run);
      for (const row of c.input) {
        expect(row.value / totals.get(row.group)!).toBe(row.value / c.regions[["서울", "부산", "대구"].indexOf(row.group)]!);
        expect(row.value / products.sum(row.product)!).toBe(row.value / c.products[["A", "B", "C"].indexOf(row.product)]!);
      }
      if (change === 5) {
        const filtered = selected.filter(r => r.product === "A");
        expect([...((await tool.aggregate(filtered, region, value)).groups)]).toEqual([["서울", 100], ["부산", 150]]);
        expect(100 / totals.get("서울")!).toBe(1 / 3);
        expect((await tool.aggregate(filtered, all, value)).groups.get("all")).toBe(250);
      }
    }
  } finally { model.dispose(); }
});

it("FEAT-073 resolves previous and running values after sequential value/order/move counterexamples", () => {
  const { model, tool, group, value } = setup();
  let input = [10, 20, 30, 40, 50].map((value, id) => ({ id, group: id === 4 ? "Y" : "X", value }));
  const read = () => tool.window(tool.select(input), group, value).map(r => [r.node.__data__.id, r.previous, r.value + (r.previous ?? 0), r.running]);
  try {
    expect(read()).toEqual([[0, null, 10, 10], [1, 10, 30, 30], [2, 20, 50, 60], [3, 30, 70, 100], [4, null, 50, 50]]);
    input[1] = { ...input[1], value: 25 };
    expect(read()).toEqual([[0, null, 10, 10], [1, 10, 35, 35], [2, 25, 55, 65], [3, 30, 70, 105], [4, null, 50, 50]]);
    input = [input[0], input[2], input[3], input[1], input[4]];
    expect(read()).toEqual([[0, null, 10, 10], [2, 10, 40, 40], [3, 30, 70, 80], [1, 40, 65, 105], [4, null, 50, 50]]);
    input = [input[0], input[1], input[2], input[4], { ...input[3], group: "Y" }];
    expect(read()).toEqual([[0, null, 10, 10], [2, 10, 40, 40], [3, 30, 70, 80], [4, null, 50, 50], [1, 50, 75, 75]]);
  } finally { model.dispose(); }
});

it("FEAT-073 captures 39→41 membership while the previous aggregate is in flight", async () => {
  const { model, tool, group, value } = setup();
  const input = [{ id: 1, group: "A", value: 39 }, { id: 2, group: "A", value: 40 }];
  const published: number[] = [];
  const goal = tool.latestAggregate<string>(r => { published.push(r.groups.get("A")!); });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  try {
    const old = tool.aggregate(tool.select(input).filter(r => r.value >= 40), group, value);
    const pending = goal.run(async () => { const result = await old; await gate; return result; });
    input[0].value = 41;
    expect(await goal.run(() => tool.aggregate(tool.select(input).filter(r => r.value >= 40), group, value))).toBe(true);
    expect((await old).groups.get("A")).toBe(40);
    release();
    expect(await pending).toBe(false);
    expect(published).toEqual([81]);
  } finally { release(); model.dispose(); }
});

it("FEAT-073 matches seeded global-key edits against independent fixture recomputation", () => {
  const { model, tool, group, value } = setup();
  const index = tool.index(r => r.id, group, value);
  const fixture = new Map<number, Row>();
  let seed = 673;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed >>> 8; };
  try {
    for (let step = 0; step < 200; step++) {
      const id = random() % 19;
      if (random() % 4 === 0) { expect(index.delete(id)).toBe(fixture.delete(id)); }
      else {
        const row = { id, group: ["A", "B", "C"][random() % 3], value: (random() % 201) - 100 };
        const target = index.get(id);
        const updated = index.upsert(row);
        if (target) expect(updated).toBe(target);
        fixture.set(id, row);
      }
      for (const g of ["A", "B", "C"]) {
        const members = [...fixture.values()].filter(r => r.group === g);
        expect(index.sum(g), `step ${step}, group ${g}`).toBe(members.length ? members.reduce((sum, r) => sum + r.value, 0) : undefined);
      }
      for (let key = 0; key < 19; key++) expect(index.get(key)?.__data__).toEqual(fixture.get(key));
    }
  } finally { model.dispose(); }
});

it("rejects a target data accessor before it can reenter and corrupt totals", () => {
  const { model, tool, group, value } = setup();
  const index = tool.index(r => r.id, group, value);
  const target = index.upsert(rows[0]);
  const setter = vi.fn(() => { index.upsert({ id: 100, group: "A", value: 100 }); });
  Object.defineProperty(target, "__data__", { configurable: true, get: () => rows[0], set: setter });
  expect(() => index.upsert({ ...rows[0], value: 20 })).toThrow(/accessor/);
  expect(setter).not.toHaveBeenCalled();
  expect(index.get(1)).toBe(target);
  expect(index.get(100)).toBeUndefined();
  expect(index.sum("A")).toBe(10);
  model.dispose();
});

it("captures singleton groups with only four bytes per input before reduction", async () => {
  const { model, tool, group, value } = setup();
  const selected = tool.select(Array.from({ length: 100 }, (_, id) => ({ id, group: String(id), value: 0.5 })));
  const Native = Float32Array;
  const buffers = new Set<ArrayBufferLike>();
  vi.stubGlobal("Float32Array", new Proxy(Native, {
    construct(target, args) {
      const view = Reflect.construct(target, args) as Float32Array;
      buffers.add(view.buffer);
      return view;
    },
  }));
  try {
    const pending = tool.aggregate(selected, group, value, { backend: "wasm", precision: "f32" });
    const bytes = [...buffers].reduce((bytes, buffer) => bytes + buffer.byteLength, 0);
    expect((await pending).groups.size).toBe(100);
    expect(bytes).toBe(400);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it("bounds WASM storage without resizing per input and ignores spare capacity", async () => {
  const { model, tool, group, value } = setup();
  const Native = Float32Array;
  const lengths: number[] = [];
  vi.stubGlobal("Float32Array", new Proxy(Native, {
    construct(target, args) {
      const view = Reflect.construct(target, args) as Float32Array;
      lengths.push(view.length);
      return view;
    },
  }));
  try {
    const selected = tool.select(Array.from({ length: 512 }, (_, id) => ({ id, group: "A", value: id === 511 ? -1 : 1 })));
    const pending = tool.aggregate(selected, group, value, { backend: "wasm", precision: "f32" });
    const allocated = lengths.slice();
    expect((await pending).groups.get("A")).toBe(510);
    expect(allocated).toEqual([1, 2, 4, 8, 16, 32, 64, 128, 256, 256]);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it("explains both actual paths when calibrated auto uses mixed group sizes", async () => {
  const { model, tool, group, value } = setup();
  const input = [1, 2, 3, 4].map((value, id) => ({ id, group: "A", value }));
  input.push({ id: 4, group: "B", value: 9 });
  const result = await tool.aggregate(tool.select(input), group, value, { precision: "f32", minRowsForWasm: 4 });
  expect([...result.groups]).toEqual([["A", 10], ["B", 9]]);
  expect(result.backend).toBe("mixed");
  expect(result.reason).toMatch(/JS.*below/);
  model.dispose();
});

it("does not acquire a device or submit when disposed during adapter acquisition", async () => {
  const { model, tool, group, value } = setup();
  let resolveAdapter!: (adapter: object) => void;
  let started!: () => void;
  const acquiring = new Promise<void>(resolve => { started = resolve; });
  const requestDevice = vi.fn(async () => { throw new Error("unexpected device acquisition"); });
  vi.stubGlobal("navigator", { gpu: { requestAdapter: () => {
    started();
    return new Promise(resolve => { resolveAdapter = resolve; });
  } } });
  try {
    const pending = tool.aggregate(tool.select(rows), group, value, { backend: "webgpu", precision: "f32" });
    const rejected = expect(pending).rejects.toThrow(/live Model/i);
    await acquiring;
    model.dispose();
    resolveAdapter({ requestDevice });
    await rejected;
    expect(requestDevice).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it("moves one global key without recreating its target and removes empty groups", () => {
  const { model, tool, group, value } = setup();
  const index = tool.index(r => r.id, group, value);
  for (const row of rows) index.upsert(row);
  const original = index.get(2);
  expect(original).toBeDefined();
  expect(index.sum("A")).toBe(30);
  expect(index.upsert({ ...rows[1], group: "B" })).toBe(original);
  expect(index.sum("A")).toBe(10);
  expect(index.sum("B")).toBe(50);
  expect(index.upsert(rows[1])).toBe(original);
  expect(index.delete(3)).toBe(true);
  expect(index.sum("B")).toBeUndefined();
  model.dispose();
  expect(() => index.upsert(rows[0])).toThrow();
});

it.each(["js", "wasm", "auto"] as const)("aggregates captured input with %s", async backend => {
  const { model, tool, group, value } = setup();
  const data = rows.map(row => ({ ...row }));
  const pending = tool.aggregate(tool.select(data), group, value, { backend, precision: "f32" });
  data[1].value = 0;
  const result = await pending;
  expect([...result.groups]).toEqual([["A", 30], ["B", 30]]);
  if (backend !== "auto") expect(result.backend).toBe(backend);
  model.dispose();
});

it("keeps typed keys distinct, preserves target properties, and recreates deleted keys", () => {
  const { model, tool, group, value } = setup();
  const index = tool.index(r => r.id as number | string, group, value);
  const target = index.upsert(rows[0]);
  Object.assign(target, { custom: 7 });
  expect(index.upsert({ ...rows[0], group: "B", value: 4 })).toBe(target);
  expect(target).toMatchObject({ custom: 7, __data__: { group: "B", value: 4 } });
  expect(index.get("1")).toBeUndefined();
  expect(index.sum("A")).toBeUndefined();
  expect(index.sum("B")).toBe(4);
  expect(index.delete(1)).toBe(true);
  expect(index.delete(1)).toBe(false);
  expect(index.upsert(rows[0])).not.toBe(target);
  model.dispose();
});

it('rejects a real owner disposed while GPU mapping is pending and unmaps completion', async () => {
  const { model, tool, group, value } = setup();
  const gpu = fakeGpu({ stallMap: true });
  let disposed = false;
  try {
    const pending = tool.aggregate(tool.select(rows), group, value, { backend: 'webgpu', precision: 'f32' });
    const rejected = expect(pending).rejects.toThrow(/live Model/i);
    await gpu.mapping;
    model.dispose();
    disposed = true;
    gpu.finishMap();
    await rejected;
    expect(gpu.buffers).toHaveLength(3);
    expect(gpu.buffers[2].unmap).toHaveBeenCalledTimes(1);
    for (const buffer of gpu.buffers) expect(buffer.destroy).toHaveBeenCalledTimes(1);
    expect(gpu.device.destroy).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); if (!disposed) model.dispose(); }
});

it.each(["js", "wasm", "auto"] as const)("reduces groups across chunk boundaries with %s", async backend => {
  const { model, tool, group, value } = setup();
  const input = Array.from({ length: 513 }, (_, id) => ({ id, group: "A", value: 0.5 }));
  const result = await tool.aggregate(tool.select(input), group, value, { backend, precision: "f32" });
  expect(result.groups.get("A")).toBe(256.5);
  expect((await tool.aggregate(tool.select([]), group, value, { backend, precision: "f32" })).groups.size).toBe(0);
  model.dispose();
});

it("preserves f64 input and reports automatic backend decisions", async () => {
  const { model, tool, group, value } = setup();
  const selected = tool.select([{ id: 1, group: "A", value: 16777217 }]);
  expect((await tool.aggregate(selected, group, value, { backend: "js", precision: "f64" })).groups.get("A")).toBe(16777217);
  expect((await tool.aggregate(selected, group, value, { backend: "js", precision: "f32" })).groups.get("A")).toBe(16777216);
  const automatic = await tool.aggregate(selected, group, value, { backend: "auto" });
  expect(automatic.backend).toBe("js");
  expect(automatic.reason).toBeTruthy();
  await expect(tool.aggregate(selected, group, value, { backend: "wasm", precision: "f64" })).rejects.toThrow(/f32/);
  await expect(tool.aggregate(selected, group, value, { backend: "webgpu", precision: "f64" })).rejects.toThrow(/f32/);
  model.dispose();
});

it("rejects foreign references, invalid input, and disposed pending work", async () => {
  const first = setup(), second = setup();
  await expect(first.tool.aggregate(first.tool.select(rows), second.group, first.value)).rejects.toThrow(/another/);
  expect(() => first.tool.index(r => r.id, first.group, second.value)).toThrow(/another/);
  await expect(first.tool.aggregate(first.tool.select([{ ...rows[0], value: NaN }]), first.group, first.value)).rejects.toThrow(/finite/);
  await expect(first.tool.aggregate(first.tool.select([{ ...rows[0], value: 1e40 }]), first.group, first.value, { precision: "f32" })).rejects.toThrow(/finite/);
  const pending = first.tool.aggregate(first.tool.select(rows), first.group, first.value);
  first.model.dispose();
  await expect(pending).rejects.toThrow();
  expect(() => first.tool.dimension(r => r.group)).toThrow();
  second.model.dispose();
});

it("reduces JS f64 in selection order across chunk boundaries", async () => {
  const { model, tool, group, value } = setup();
  const input = [1e16, ...new Array<number>(255).fill(0), -1e16, 1]
    .map((value, id) => ({ id, group: "A", value }));
  expect((await tool.aggregate(tool.select(input), group, value, { backend: "js", precision: "f64" })).groups.get("A")).toBe(1);
  model.dispose();
});

it("does not mutate the index when a value callback fails", () => {
  const { model, tool, group, value } = setup();
  const index = tool.index(r => r.id, group, value);
  const original = index.upsert(rows[0]);
  expect(() => index.upsert({ ...rows[0], group: "B", value: Infinity })).toThrow(/finite/);
  expect(index.get(1)).toBe(original);
  expect(original.__data__).toBe(rows[0]);
  expect(index.sum("A")).toBe(10);
  expect(index.sum("B")).toBeUndefined();
  model.dispose();
});

it("reports forced backend failure and keeps auto usable without accelerators", async () => {
  const { model, tool, group, value } = setup();
  const selected = tool.select(rows);
  vi.stubGlobal("WebAssembly", undefined);
  vi.stubGlobal("navigator", undefined);
  try {
    await expect(tool.aggregate(selected, group, value, { backend: "wasm", precision: "f32" })).rejects.toThrow(/WebAssembly/);
    await expect(tool.aggregate(selected, group, value, { backend: "webgpu", precision: "f32" })).rejects.toThrow(/WebGPU/);
    const result = await tool.aggregate(selected, group, value, { backend: "auto", precision: "f32" });
    expect([...result.groups]).toEqual([["A", 30], ["B", 30]]);
    expect(result.backend).toBe("js");
    expect(result.reason).toBeTruthy();
  } finally {
    vi.unstubAllGlobals();
    model.dispose();
  }
});
it("rejects index overflow atomically, including subtraction on delete", () => {
  const { model, tool, group, value } = setup();
  const index = tool.index(r => r.id, group, value);
  index.upsert({ id: 1, group: "A", value: 1e308 });
  expect(() => index.upsert({ id: 2, group: "A", value: 1e308 })).toThrow(/finite/);
  expect(index.get(2)).toBeUndefined();
  expect(index.sum("A")).toBe(1e308);
  index.upsert({ id: 2, group: "A", value: -1e308 });
  index.upsert({ id: 3, group: "A", value: -1e308 });
  expect(() => index.delete(1)).toThrow(/finite/);
  expect(index.get(1)).toBeDefined();
  expect(index.sum("A")).toBe(-1e308);
  model.dispose();
});

it.each(["f32", "f64"] as const)("JS %s aggregates without typed input copies", async precision => {
  const { model, tool, group, value } = setup();
  const selected = tool.select(rows);
  vi.stubGlobal("Float32Array", class { constructor() { throw new Error("input copy"); } });
  vi.stubGlobal("Float64Array", class { constructor() { throw new Error("input copy"); } });
  try {
    expect([...(await tool.aggregate(selected, group, value, { backend: "js", precision })).groups]).toEqual([["A", 30], ["B", 30]]);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it("automatically executes SIMD for a vector sized f32 group and explains fallback", async () => {
  const { model, tool, group, value } = setup();
  const selected = tool.select(Array.from({length: 1024}, (_, id) => ({ id, group: "A", value: 0.5 })));
  const result = await tool.aggregate(selected, group, value, { precision: "f32", minRowsForWasm: 1024 });
  expect(result.backend).toBe("wasm");
  expect(result.groups.get("A")).toBe(512);
  vi.stubGlobal("WebAssembly", undefined);
  try {
    const fallback = await tool.aggregate(selected, group, value, { precision: "f32", minRowsForWasm: 1024 });
    expect(fallback.backend).toBe("js");
    expect(fallback.reason).toMatch(/WebAssembly/);
    expect(fallback.groups.get("A")).toBe(512);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it.each(["js", "wasm", "auto"] as const)("rejects nonfinite aggregate results on %s", async backend => {
  const { model, tool, group, value } = setup();
  const selected = tool.select([{id: 1, group: "A", value: 3e38}, {id: 2, group: "A", value: 3e38}]);
  await expect(tool.aggregate(selected, group, value, { backend, precision: "f32" })).rejects.toThrow(/finite/);
  model.dispose();
});
it("keeps Dimension and Measure brands distinct", () => {
  const { model, tool } = setup();
  const dimension = tool.dimension(row => row.value);
  const measure = tool.measure(row => row.value);
  if (false) {
    // @ts-expect-error A numeric dimension is not a measure.
    const wrongMeasure: typeof measure = dimension;
    // @ts-expect-error A measure is not a numeric dimension.
    const wrongDimension: typeof dimension = measure;
    void wrongMeasure; void wrongDimension;
  }
  model.dispose();
});

it("default auto f32 avoids capture for large groups", async () => {
 const { model, tool, group, value } = setup();
 const selected = tool.select(Array.from({length:2048}, (_,id)=>({id,group:"A",value:0.5})));
 vi.stubGlobal("Float32Array", class { constructor() { throw new Error("input copy"); } });
 try {
 const result = await tool.aggregate(selected, group, value, {precision:"f32"});
 expect(result.backend).toBe("js"); expect(result.reason).toMatch(/default single pass/); expect(result.groups.get("A")).toBe(1024);
 } finally { vi.unstubAllGlobals(); model.dispose(); }
});
it.each(["wasm", "webgpu"] as const)("reports no execution for empty forced %s", async backend => {
 const {model,tool,group,value}=setup();
 const result=await tool.aggregate(tool.select([]),group,value,{backend,precision:"f32"});
 expect(result.backend).toBe("js"); expect(result.reason).toMatch(/empty/i); model.dispose();
});
it("keeps totals unchanged when a frozen target rejects update",()=>{
 const {model,tool,group,value}=setup(); const index=tool.index(r=>r.id,group,value);
 const target=index.upsert(rows[0]); Object.freeze(target);
 expect(()=>index.upsert({...rows[0],group:"B",value:40})).toThrow();
 expect(index.sum("A")).toBe(10); expect(index.sum("B")).toBeUndefined();
 expect(target.__data__).toBe(rows[0]); expect(index.delete(1)).toBe(true);
 expect(index.sum("A")).toBeUndefined(); model.dispose();
});
it("honors calibrated boundary and validates calibration",async()=>{
 const {model,tool,group,value}=setup();
 for(const [length,backend] of [[3,"js"],[4,"wasm"],[5,"wasm"]] as const){
 const input=Array.from({length},(_,id)=>({id,group:"A",value:0.5}));
 const result=await tool.aggregate(tool.select(input),group,value,{precision:"f32",minRowsForWasm:4});
 expect(result.backend).toBe(backend); expect(result.groups.get("A")).toBe(length/2);
 }
 for(const minRowsForWasm of [0,-1,1.5,NaN,Infinity]) await expect(tool.aggregate(tool.select(rows),group,value,{minRowsForWasm})).rejects.toThrow(/minRowsForWasm/);
 model.dispose();
});

it("calibrated fallback reads each datum once and preserves sequential f32 totals", async () => {
  const { model, tool, group } = setup();
  let reads = 0;
  const value = tool.measure(row => { reads++; return row.value; });
  const input = [16777216, 1, -16777216, 1].map((value, id) => ({ id, group: "A", value }));
  vi.stubGlobal("WebAssembly", undefined);
  try {
    const result = await tool.aggregate(tool.select(input), group, value, { precision: "f32", minRowsForWasm: 4 });
    expect(result.backend).toBe("js");
    expect(result.reason).toMatch(/WebAssembly/);
    expect(result.groups.get("A")).toBe(1);
    expect(reads).toBe(4);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});
it("manual force ignores the auto calibration threshold", async () => {
  const { model, tool, group, value } = setup();
  const result = await tool.aggregate(tool.select(rows), group, value, { backend: "wasm", precision: "f32", minRowsForWasm: 99999 });
  expect(result.backend).toBe("wasm");
  expect([...result.groups]).toEqual([["A", 30], ["B", 30]]);
  model.dispose();
});

it.each(["delete", "replace", "move"] as const)("preserves a small group remainder after %s of a large value", action => {
  const { model, tool, group } = setup();
  let reads = 0;
  const value = tool.measure(row => { reads++; return row.value; });
  const index = tool.index(row => row.id, group, value);
  index.upsert({ id: 1, group: "A", value: 1e16 });
  index.upsert({ id: 2, group: "A", value: 1 });
  if (action === "delete") index.delete(1);
  else index.upsert({ id: 1, group: action === "move" ? "B" : "A", value: action === "move" ? 1e16 : 0 });
  expect(index.sum("A")).toBe(1);
  expect(reads).toBe(action === "delete" ? 2 : 3);
  index.delete(2);
  expect(index.sum("A")).toBe(action === "replace" ? 0 : undefined);
  model.dispose();
});

it.each([1, -1])("preserves all magnitude levels after removals with sign %s", sign => {
  const { model, tool, group } = setup();
  const read = vi.fn((row: Row) => row.value);
  const index = tool.index(row => row.id, group, tool.measure(read));
  [1e40, 1e20, 1].forEach((value, id) => index.upsert({ id, group: "A", value: sign * value }));
  index.delete(0); index.delete(1);
  expect(index.sum("A")).toBe(sign);
  index.delete(2);
  read.mockClear();
  [1e40, 1e20, 1, Number.MIN_VALUE].forEach((value, id) => index.upsert({ id, group: "A", value: sign * value }));
  index.delete(0); index.delete(1);
  expect(index.sum("A")).toBe(sign);
  index.delete(2);
  expect(index.sum("A")).toBe(sign * Number.MIN_VALUE);
  expect(read).toHaveBeenCalledTimes(4);
  model.dispose();
});

it("rounds exact index sums once with ties to even in both directions", () => {
  const { model, tool, group, value } = setup();
  const index = tool.index(row => row.id, group, value);
  for (const sign of [1, -1]) {
    index.upsert({ id: 0, group: "A", value: sign });
    index.upsert({ id: 1, group: "A", value: sign * 2 ** -53 });
    expect(index.sum("A")).toBe(sign);
    index.upsert({ id: 2, group: "A", value: sign * Number.MIN_VALUE });
    expect(index.sum("A")).toBe(sign * (1 + Number.EPSILON));
    index.delete(2);
    index.upsert({ id: 0, group: "A", value: sign * (1 + Number.EPSILON) });
    expect(index.sum("A")).toBe(sign * (1 + 2 * Number.EPSILON));
    index.delete(0); index.delete(1);
  }
  model.dispose();
});

it("rejects rounded overflow atomically on insert, move and delete", () => {
  const { model, tool, group, value } = setup();
  const index = tool.index(row => row.id, group, value);
  const maximum = { id: 0, group: "A", value: Number.MAX_VALUE };
  const target = index.upsert(maximum);
  index.upsert({ id: 1, group: "A", value: 2 ** 969 });
  const moving = index.upsert({ id: 2, group: "B", value: 2 ** 969 });
  expect(() => index.upsert({ id: 3, group: "A", value: 2 ** 969 })).toThrow(/finite/);
  expect(index.get(3)).toBeUndefined();
  expect(() => index.upsert({ id: 2, group: "A", value: 2 ** 969 })).toThrow(/finite/);
  expect(index.get(2)).toBe(moving);
  expect(moving.__data__.group).toBe("B");
  expect(index.sum("A")).toBe(Number.MAX_VALUE);
  expect(index.sum("B")).toBe(2 ** 969);
  index.upsert({ id: 4, group: "A", value: -(2 ** 969) });
  index.upsert({ id: 5, group: "A", value: 2 ** 969 });
  expect(() => index.delete(4)).toThrow(/finite/);
  expect(index.get(4)?.__data__.value).toBe(-(2 ** 969));
  expect(index.get(0)).toBe(target);
  expect(target.__data__).toBe(maximum);
  expect(index.sum("A")).toBe(Number.MAX_VALUE);
  model.dispose();
});

it("reuses derived DAG dependencies once per row and rejects foreign references", async () => {
  const { model, tool, group } = setup();
  let calls = 0;
  const base = tool.measure(r => { calls++; return r.value; });
  const twice = tool.derive([base, base], (a, b) => a + b);
  const result = await tool.aggregate(tool.select(rows), group, tool.derive([twice, base], (a, b) => a + b));
  expect([...result.groups]).toEqual([["A", 90], ["B", 90]]);
  expect(calls).toBe(3);
  const other = setup();
  expect(() => tool.derive([other.value], a => a)).toThrow(/another/);
  other.model.dispose(); model.dispose();
});

it("N4/N9 ranks ties independent of selection order and keeps running/previous in selection order", () => {
  const { model, tool, group, value } = setup();
  const input = [9, 3, 9, 10].map((value, id) => ({ id, group: "A", value }));
  const result = tool.window(tool.select(input), group, value);
  expect(result.map(r => [r.running, r.rank, r.previous])).toEqual([[9, 2, null], [12, 4, 9], [21, 2, 3], [31, 1, 9]]);
  model.dispose();
});

it("N5 inclusive time boundaries and previous use explicit selection history", () => {
  const { model, tool, group, value } = setup();
  const input = [4, 5, 10, 11].map((id, i) => ({ id, group: "A", value: [3, 2, 7, 1][i] }));
  const result = tool.window(tool.select(input), group, value, { time: tool.measure(r => r.id), from: 5, to: 10 });
  expect(result.map(r => r.timeTotal)).toEqual([9, 9, 9, 9]);
  expect(result[0].previous).toBeNull();
  model.dispose();
});

it("managed aggregate publishes only latest completion and disposes superseded work", async () => {
  const { model, tool, group, value } = setup();
  const published: number[] = [];
  const goal = tool.latestAggregate<string>(r => { published.push(r.groups.get("A")!); });
  let finish!: (r: import("behavon").AggregateResult<string>) => void;
  const old = goal.run(() => new Promise(resolve => { finish = resolve; }));
  await goal.run(() => tool.aggregate(tool.select([{ id: 1, group: "A", value: 40 }]), group, value));
  finish({ groups: new Map([["A", 20]]), backend: "js" });
  expect(await old).toBe(false);
  expect(published).toEqual([40]);
  const pending = goal.run(() => tool.aggregate(tool.select(rows), group, value));
  goal.dispose();
  expect(await pending).toBe(false);
  model.dispose();
});

it("N1/N6/N11 parameter, key membership and denominator changes use current selections", async () => {
  const { model, tool, value } = setup();
  const all = tool.dimension(() => "all");
  const input = tool.select(rows);
  const total = async (limit: number, keys: number[]) => (await tool.aggregate(input.filter(r => r.value >= limit && keys.includes(r.id)), all, value)).groups.get("all") ?? 0;
  expect(await total(10, [1, 2])).toBe(30);
  expect(await total(15, [1, 2])).toBe(20);
  expect(await total(15, [2, 3])).toBe(50);
  expect(20 / await total(0, [1, 2, 3])).toBe(1 / 3);
  expect(20 / await total(15, [2, 3])).toBe(0.4);
  model.dispose();
});

it("N2/N3 shared derived total is evaluated once per row and changes cross-group membership", async () => {
  const { model, tool, value } = setup();
  const all = tool.dimension(() => "all");
  const input = [{ id: 1, group: "A", value: 3 }, { id: 2, group: "B", value: 6 }, { id: 3, group: "C", value: 3 }];
  const observe = async () => {
    const total = (await tool.aggregate(tool.select(input), all, value)).groups.get("all")!;
    return [total, input.filter(r => r.value > total / 3).map(r => r.group)];
  };
  expect(await observe()).toEqual([12, ["B"]]);
  input[0].value = 12;
  expect(await observe()).toEqual([21, ["A"]]);
  model.dispose();
});

it("N7/N8 explicit finite filtering leaves no phantom empty group", async () => {
  const { model, tool, group, value } = setup();
  const input = [NaN, Infinity, -Infinity, -0].map((value, id) => ({ id, group: "A", value }));
  const observe = () => tool.aggregate(tool.select(input).filter(r => Number.isFinite(r.value)), group, value);
  expect([...(await observe()).groups]).toEqual([["A", 0]]);
  input[3].value = NaN;
  expect([...(await observe()).groups]).toEqual([]);
  input[1].value = 12;
  expect([...(await observe()).groups]).toEqual([["A", 12]]);
  model.dispose();
});

it("N10 global keys retain targets through movement and distinguish numeric/string keys", () => {
  const { model, tool, group, value } = setup();
  const index = tool.index<string | number, string>(r => r.id, group, value);
  const target = index.upsert(rows[1]);
  index.upsert({ ...rows[1], group: "B" });
  expect(index.get(2)).toBe(target);
  expect(index.get("2")).toBeUndefined();
  expect(index.sum("A")).toBeUndefined();
  expect(index.sum("B")).toBe(20);
  index.upsert(rows[1]);
  expect(index.get(2)).toBe(target);
  expect(index.sum("A")).toBe(20);
  expect(index.sum("B")).toBeUndefined();
  model.dispose();
});

it("captures dependency lists and rejects forged cyclic/foreign dependencies before reading rows", async () => {
  const { model, tool, group, value } = setup();
  const dependencies = [value];
  const derived = tool.derive(dependencies, a => a * 2);
  dependencies[0] = derived;
  expect([...(await tool.aggregate(tool.select(rows), group, derived)).groups]).toEqual([["A", 60], ["B", 60]]);
  expect(() => tool.derive([{} as typeof value], a => a)).toThrow(/another/);
  model.dispose();
});


it("window state is isolated per group and shares time/value dependencies", () => {
  const { model, tool, group } = setup();
  let calls = 0;
  const value = tool.measure(r => { calls++; return r.value; });
  const result = tool.window(tool.select(rows), group, value, { time: value, from: 20, to: 30 });
  expect(result.map(r => [r.running, r.previous, r.rank, r.timeTotal])).toEqual([[10, null, 2, 20], [30, 10, 1, 20], [30, null, 1, 30]]);
  expect(calls).toBe(3);
  expect(() => tool.window(tool.select(rows), group, value, { time: value, from: 2, to: 1 })).toThrow(/window/);
  model.dispose();
});

it("latest goal suppresses superseded failures and blocks model-disposed publication", async () => {
  const { model, tool, group, value } = setup();
  let published = 0;
  const goal = tool.latestAggregate<string>(() => { published++; });
  let reject!: (error: Error) => void;
  const old = goal.run(() => new Promise((_resolve, fail) => { reject = fail; }));
  expect(await goal.run(() => tool.aggregate(tool.select(rows), group, value))).toBe(true);
  reject(new Error("old failure"));
  expect(await old).toBe(false);
  const pending = goal.run(() => tool.aggregate(tool.select(rows), group, value));
  model.dispose();
  await expect(pending).rejects.toThrow();
  expect(published).toBe(1);
});

it("reverse goal completion leaves Snapshot and subscription count at the latest result", async () => {
  const channel = Behavon.createId(Behavon.SnapshotType<number>());
  function Owner() {
    const tool = Behavon.useSelection<Row>();
    const [, publish] = Behavon.useSnapshot(channel);
    const accept = Behavon.useCallback((result: import("behavon").AggregateResult<string>) => {
      publish(result.groups.get("A") ?? 0);
    }, [publish]);
    return { tool, accept };
  }
  const model = Behavon.createModel(Owner, undefined);
  const { tool, accept } = inspectModelInstanceForTests(model).output as ReturnType<typeof Owner>;
  const goal = tool.latestAggregate(accept);
  const seen: number[] = [];
  const read = Behavon.getSnapshot(channel);
  const off = Behavon.subscribe(channel)(() => { seen.push(read()!); });
  let finish!: (result: import("behavon").AggregateResult<string>) => void;
  const pending = goal.run(() => new Promise(resolve => { finish = resolve; }));
  expect(await goal.run(async () => ({ groups: new Map([["A", 40]]), backend: "js" }))).toBe(true);
  finish({ groups: new Map([["A", 20]]), backend: "js" });
  expect(await pending).toBe(false);
  expect(read()).toBe(40);
  expect(seen).toEqual([40]);
  goal.dispose(); off(); model.dispose();
});

it('routes GPU calibrated boundaries per group and reuses its device across chunks', async () => {
  const { model, tool, group } = setup();
  const gpu = fakeGpu();
  let reads = 0;
  const value = tool.measure(row => { reads++; return row.value; });
  try {
    for (const [length, backend] of [[3, 'js'], [4, 'webgpu'], [5, 'webgpu']] as const) {
      const input = Array.from({ length }, (_, id) => ({ id, group: 'A', value: 0.5 }));
      const result = await tool.aggregate(tool.select(input), group, value, { precision: 'f32', minRowsForWebGPU: 4 });
      expect(result.backend).toBe(backend); expect(result.groups.get('A')).toBe(length / 2);
    }
    const before = gpu.requestDevice.mock.calls.length;
    const input = Array.from({ length: 513 }, (_, id) => ({ id, group: 'A', value: 0.5 }));
    const result = await tool.aggregate(tool.select(input), group, value, { precision: 'f32', minRowsForWebGPU: 4 });
    expect(result.groups.get('A')).toBe(256.5);
    expect(gpu.requestDevice.mock.calls.length - before).toBe(1);
    expect(reads).toBe(525);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it('reports GPU SIMD and JS mixed routes and falls back without rereading callbacks', async () => {
  const { model, tool, group } = setup();
  fakeGpu();
  let reads = 0;
  const value = tool.measure(row => { reads++; return row.value; });
  const input = ['A', 'A', 'A', 'A', 'B', 'B', 'C'].map((group, id) => ({ id, group, value: 0.5 }));
  try {
    const result = await tool.aggregate(tool.select(input), group, value, { precision: 'f32', minRowsForWebGPU: 4, minRowsForWasm: 2 });
    expect(result.backend).toBe('mixed'); expect(result.reason).toMatch(/WebGPU/); expect(result.reason).toMatch(/SIMD/); expect(result.reason).toMatch(/JS/);
    expect([...result.groups]).toEqual([['A', 2], ['B', 1], ['C', 0.5]]);
    fakeGpu({ failMap: true });
    const fallback = await tool.aggregate(tool.select(input), group, value, { precision: 'f32', minRowsForWebGPU: 4, minRowsForWasm: 2 });
    expect(fallback.backend).toBe('mixed'); expect(fallback.reason).toMatch(/readback unavailable/);
    expect([...fallback.groups]).toEqual([['A', 2], ['B', 1], ['C', 0.5]]);
    expect(reads).toBe(14);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});


it('propagates a one-shot liveness failure before submission without auto fallback', async () => {
  const gpu = fakeGpu();
  let invalid = false;
  const tool = dimensionTool<{ value: number }>(() => {
    if (invalid) { invalid = false; throw new Error('owner disposed once'); }
  }, fn => fn());
  const group = tool.dimension(() => 'A');
  const value = tool.measure(row => row.value);
  const original = gpu.device.createCommandEncoder;
  gpu.device.createCommandEncoder = () => {
    const encoder = original();
    encoder.finish = () => { invalid = true; return {}; };
    return encoder;
  };
  try {
    const rows = [{ __data__: { value: 1 } }] as unknown as Parameters<typeof tool.aggregate>[0];
    await expect(tool.aggregate(rows, group, value, { precision: 'f32', minRowsForWebGPU: 1, minRowsForWasm: 1 })).rejects.toThrow('owner disposed once');
    expect(gpu.device.queue.submit).not.toHaveBeenCalled();
    expect(gpu.device.destroy).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});


it.each(['adapter', 'pipeline', 'map', 'readback', 'validation'] as const)('auto falls back after %s failure and manual GPU rejects', async stage => {
  const { model, tool, group } = setup();
  let reads = 0;
  const value = tool.measure(row => { reads++; return row.value; });
  function install() {
    const gpu = fakeGpu();
    const failure = new Error(stage + ' unavailable');
    if (stage === 'adapter') gpu.requestAdapter.mockRejectedValue(failure);
    if (stage === 'pipeline') gpu.device.createComputePipelineAsync.mockRejectedValue(failure);
    if (stage === 'validation') gpu.device.popErrorScope.mockResolvedValue({ message: failure.message } as never);
    const original = gpu.device.createBuffer;
    gpu.device.createBuffer = options => {
      const buffer = original(options);
      if (stage === 'map') buffer.mapAsync = async () => { throw failure; };
      if (stage === 'readback') buffer.getMappedRange = () => { throw failure; };
      return buffer;
    };
    return gpu;
  }
  try {
    install();
    vi.stubGlobal('WebAssembly', undefined);
    const result = await tool.aggregate(tool.select(rows), group, value, { precision: 'f32', minRowsForWebGPU: 1, minRowsForWasm: 1 });
    expect(result.backend).toBe('js');
    expect(result.reason).toContain(stage + ' unavailable');
    expect(result.reason).toMatch(/WebAssembly/);
    expect([...result.groups]).toEqual([['A', 30], ['B', 30]]);
    install();
    await expect(tool.aggregate(tool.select(rows), group, value, { backend: 'webgpu', precision: 'f32' })).rejects.toThrow(stage + ' unavailable');
    expect(reads).toBe(6);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it('rejects GPU arithmetic overflow and input callback errors without fallback', async () => {
  const { model, tool, group, value } = setup();
  const gpu = fakeGpu();
  try {
    const input = [3e38, 3e38].map((value, id) => ({ id, group: 'A', value }));
    await expect(tool.aggregate(tool.select(input), group, value, { precision: 'f32', minRowsForWebGPU: 1, minRowsForWasm: 1 })).rejects.toThrow(/finite/i);
    const bad = tool.measure(() => { throw new Error('invalid datum'); });
    await expect(tool.aggregate(tool.select(rows), group, bad, { precision: 'f32', minRowsForWebGPU: 1 })).rejects.toThrow('invalid datum');
    expect(gpu.requestDevice).toHaveBeenCalledTimes(1);
    for (const minRowsForWebGPU of [0, -1, 1.5, NaN, Infinity]) {
      await expect(tool.aggregate(tool.select(rows), group, value, { minRowsForWebGPU })).rejects.toThrow(/minRowsForWebGPU/);
    }
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it('restarts a partially reduced GPU group on SIMD without duplicated input reads', async () => {
  const { model, tool, group } = setup();
  const gpu = fakeGpu();
  let reads = 0, maps = 0;
  const value = tool.measure(row => { reads++; return row.value; });
  const original = gpu.device.createBuffer;
  gpu.device.createBuffer = options => {
    const buffer = original(options);
    buffer.mapAsync = async () => { if (++maps === 2) throw new Error('second batch unavailable'); };
    return buffer;
  };
  try {
    const input = Array.from({ length: 65537 }, (_, id) => ({ id, group: 'A', value: 0.5 }));
    const result = await tool.aggregate(tool.select(input), group, value, { precision: 'f32', minRowsForWebGPU: 1, minRowsForWasm: 1 });
    expect(result.backend).toBe('wasm'); expect(result.groups.get('A')).toBe(32768.5);
    expect(result.reason).toMatch(/second batch unavailable/);
    expect(reads).toBe(65537);
    expect(gpu.requestDevice).toHaveBeenCalledTimes(1);
    expect(gpu.device.destroy).toHaveBeenCalledTimes(1);
    for (const buffer of gpu.buffers) expect(buffer.destroy).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it('retains explicit GPU sum even below both automatic thresholds', async () => {
  const { model, tool, group, value } = setup();
  const gpu = fakeGpu();
  try {
    const result = await tool.aggregate(tool.select(rows), group, value, {
      backend: 'webgpu', precision: 'f32', minRowsForWebGPU: 99999, minRowsForWasm: 99999,
    });
    expect(result.backend).toBe('webgpu');
    expect([...result.groups]).toEqual([['A', 30], ['B', 30]]);
    expect(gpu.requestDevice).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});
it("batches GPU chunks at 65536 rows while preserving group totals and tails", async () => {
  const { model, tool, group, value } = setup();
  const gpu = fakeGpu();
  try {
    const input = Array.from({ length: 65537 }, (_, id) => ({ id, group: "A", value: 0.5 }));
    input.push({ id: 65537, group: "B", value: 17 });
    const result = await tool.aggregate(tool.select(input), group, value, { backend: "webgpu", precision: "f32" });
    expect([...result.groups]).toEqual([["A", 32768.5], ["B", 17]]);
    expect(gpu.device.queue.submit).toHaveBeenCalledTimes(2);
    expect(gpu.buffers).toHaveLength(3);
    expect(gpu.device.destroy).toHaveBeenCalledTimes(1);
    for (const buffer of gpu.buffers) expect(buffer.destroy).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it('keeps GPU chunk partials in sequential f32 group order', async () => {
  const { model, tool, group, value } = setup();
  const gpu = fakeGpu();
  try {
    const input = Array.from({ length: 513 }, (_, id) => ({ id, group: 'A', value: 0 }));
    input[0].value = 1e20;
    input[256].value = 1;
    input[512].value = -1e20;
    const result = await tool.aggregate(tool.select(input), group, value, { backend: 'webgpu', precision: 'f32' });
    expect(result.groups.get('A')).toBe(0);
    expect(gpu.device.queue.submit).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it.each(['webgpu', 'auto'] as const)('combines small groups on %s without rereading callbacks', async backend => {
  const { model, tool } = setup();
  const gpu = fakeGpu();
  const groupRead = vi.fn((r: Row) => r.group), valueRead = vi.fn((r: Row) => r.value);
  const group = tool.dimension(groupRead), value = tool.measure(valueRead);
  try {
    const input = Array.from({ length: 257 }, (_, id) => ({ id, group: String(id), value: id + 1 }));
    const pending = tool.aggregate(tool.select(input), group, value, { backend, precision: 'f32', minRowsForWebGPU: 1 });
    expect(groupRead).toHaveBeenCalledTimes(257);
    expect(valueRead).toHaveBeenCalledTimes(257);
    input[0].value = -99;
    const result = await pending;
    expect(result.groups.size).toBe(257);
    expect(result.groups.get('0')).toBe(1);
    expect(result.groups.get('255')).toBe(256);
    expect(result.groups.get('256')).toBe(257);
    expect(gpu.device.queue.submit).toHaveBeenCalledTimes(2);
    expect(groupRead).toHaveBeenCalledTimes(257);
    expect(valueRead).toHaveBeenCalledTimes(257);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it('reports opt-in public GPU stage timings and bytes with unsupported device time explicit', async () => {
  const { model, tool, group, value } = setup();
  const gpu = fakeGpu();
  try {
    const result = await tool.aggregate(tool.select(rows), group, value, { backend: 'webgpu', precision: 'f32', timing: 'timestamp' });
    expect([...result.groups]).toEqual([['A', 30], ['B', 30]]);
    expect(result.timing).toMatchObject({ submissions: 1, uploads: 1, maps: 1, uploadBytes: 2048, readbackBytes: 8, gpuMs: null });
    for (const stage of ['writeMs', 'encodeMs', 'submitMs', 'mapMs', 'mergeMs'] as const) {
      expect(result.timing![stage]).toBeGreaterThanOrEqual(0);
    }
    expect(gpu.requestDevice).toHaveBeenCalledWith(undefined);
    const plain = await tool.aggregate(tool.select(rows), group, value, { backend: 'webgpu', precision: 'f32' });
    expect(plain).not.toHaveProperty('timing');
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it.each([65535, 65536, 65537])('keeps the %i row boundary and neighboring group independent', async length => {
  const { model, tool, group, value } = setup();
  const gpu = fakeGpu();
  try {
    const input = Array.from({ length }, (_, id) => ({ id, group: 'A', value: 0.5 }));
    input.push({ id: length, group: 'B', value: 17 });
    const result = await tool.aggregate(tool.select(input), group, value, { backend: 'webgpu', precision: 'f32' });
    expect([...result.groups]).toEqual([['A', length / 2], ['B', 17]]);
    expect(gpu.device.queue.submit).toHaveBeenCalledTimes(2);
    expect(gpu.buffers.reduce((bytes, buffer) => bytes + buffer.data.byteLength, 0)).toBeLessThan(16 * 1024 * 1024);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it('replays all grouped work after loss without dropping the lookahead or rereading input', async () => {
  const { model, tool } = setup();
  const gpu = fakeGpu({ stallMap: true });
  const read = vi.fn((r: Row) => r.value);
  try {
    const input = Array.from({ length: 255 }, (_, id) => ({ id, group: String(id), value: 1 }));
    for (let id = 0; id < 513; id++) input.push({ id: 255 + id, group: 'tail', value: 0.5 });
    const pending = tool.aggregate(tool.select(input), tool.dimension(r => r.group), tool.measure(read), {
      precision: 'f32', minRowsForWebGPU: 1, minRowsForWasm: 1,
    });
    await gpu.mapping;
    gpu.lose({ message: 'grouped map lost' });
    const result = await pending;
    expect(result.backend).toBe('wasm');
    expect(result.groups.size).toBe(256);
    expect([...result.groups.keys()].slice(-2)).toEqual(['254', 'tail']);
    expect(result.groups.get('254')).toBe(1);
    expect(result.groups.get('tail')).toBe(256.5);
    expect(read).toHaveBeenCalledTimes(768);
    expect(gpu.device.queue.submit).toHaveBeenCalledTimes(1);
    gpu.finishMap();
    await vi.waitFor(() => expect(gpu.buffers[2].unmap).toHaveBeenCalledTimes(1));
    for (const buffer of gpu.buffers) expect(buffer.destroy).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});

it('captures timing options before suspension and rejects invalid controls before callbacks', async () => {
  const { model, tool, group, value } = setup();
  fakeGpu();
  try {
    const options = { backend: 'webgpu' as const, precision: 'f32' as const, timing: true };
    const pending = tool.aggregate(tool.select(rows), group, value, options);
    options.timing = false;
    expect(await pending).toHaveProperty('timing');
    const read = vi.fn((r: Row) => r.value);
    await expect(tool.aggregate(tool.select(rows), group, tool.measure(read), { timing: 'invalid' as never })).rejects.toThrow(/timing/);
    expect(read).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); model.dispose(); }
});
