import { afterEach, expect, test, vi } from "vitest";
import { ALL, WORDS } from "./mobility-types";
import { createGpu } from "./mobility-gpu";

afterEach(() => vi.unstubAllGlobals());

test("rejects unavailable WebGPU rather than returning CPU results", async () => {
  vi.stubGlobal("navigator", {});
  await expect(createGpu()).rejects.toThrow(/WebGPU/);
});

test("rejects an adapter below the required workgroup memory limit and releases device", async () => {
  const destroy = vi.fn();
  vi.stubGlobal("navigator", { gpu: { requestAdapter: async () => ({ requestDevice: async () => ({
    limits: { maxComputeWorkgroupStorageSize: 1024 }, destroy,
  }) }) } });
  await expect(createGpu()).rejects.toThrow(/limit/);
  expect(destroy).toHaveBeenCalledOnce();
});

// Executed by the browser harness on a real GPU; Node cannot validate WGSL execution.
test.skipIf(!(globalThis.navigator as unknown as { gpu?: unknown } | undefined)?.gpu)("GPU computes every statistic and filters all six columns", async () => {
  const kernel = await createGpu();
  const data = {
    hour: new Uint32Array([0, 24, 672, 673, 674, 675]),
    origin: new Uint32Array([1, 1, 1, 2, 1, 1]),
    destination: new Uint32Array([2, 3, 15, 4, 5, 6]),
    fare: new Uint32Array([100, 2000, 3000, 4000, 5000, 6000]),
    minutes: new Uint32Array([1, 2, 3, 4, 5, 6]),
    meters: new Uint32Array([100, 200, 300, 400, 500, 600]),
  };
  try {
    const expected = new Uint32Array(WORDS);
    expected.set([1, 3000, 3, 300, 3000, 3000]);
    expected[7] = 1; expected[22] = 1; expected[221] = 1;
    expected[449] = 1; expected[457] = 1;
    expect(await kernel.run(data, 1, 5, { ...ALL, zone: 1, period: 1, from: 0, to: 2, minMeters: 250, maxMeters: 450 })).toEqual(expected);
    const empty = new Uint32Array(WORDS); empty[4] = 0xffffffff;
    expect(await kernel.run(data, 0, 0, ALL)).toEqual(empty);
  } finally { kernel.dispose(); }
  await expect(kernel.run(data, 0, 1, ALL)).rejects.toThrow(/disposed/);
});

test.skipIf(!(globalThis.navigator as unknown as { gpu?: unknown } | undefined)?.gpu)("GPU reduces full blocks and tail groups without stale partials", async () => {
  const kernel = await createGpu();
  const make = (value: number) => new Uint32Array(65536).fill(value);
  const data = { hour: make(1343), origin: make(15), destination: make(15),
    fare: make(9999), minutes: make(120), meters: make(50000) };
  try {
    for (const n of [65536, 257, 1]) {
      const expected = new Uint32Array(WORDS);
      expected.set([n, n * 9999, n * 120, n * 50000, 9999, 9999]);
      expected[21] = n; expected[189] = n; expected[445] = n;
      expected[455] = n; expected[457] = n;
      expect(await kernel.run(data, 0, n, ALL)).toEqual(expected);
    }
  } finally { kernel.dispose(); }
});

function deviceFixture() {
  let lose!: (value: { message: string }) => void;
  let complete!: () => void;
  let rejectMap!: (e:Error) => void;
  const buffers: { destroy: ReturnType<typeof vi.fn>; unmap: ReturnType<typeof vi.fn> }[] = [];
  const device = {
    limits: { maxBufferSize: 2 ** 24, maxStorageBufferBindingSize: 2 ** 24,
      maxComputeWorkgroupStorageSize: 16384, maxComputeInvocationsPerWorkgroup: 256,
      maxComputeWorkgroupSizeX: 256, maxComputeWorkgroupsPerDimension: 65535,
      maxStorageBuffersPerShaderStage: 8, maxUniformBufferBindingSize: 65536 },
    lost: new Promise<{ message: string }>(resolve => { lose = resolve; }),
    destroy: vi.fn(),
    queue: { writeBuffer: vi.fn(), submit: vi.fn() },
    createBuffer: vi.fn(({ size }: { size: number }) => {
      const b = { destroy: vi.fn(), unmap: vi.fn(),
        mapAsync: () => new Promise<void>((resolve,reject) => { complete = resolve; rejectMap = reject; }),
        getMappedRange: () => new ArrayBuffer(size) };
      buffers.push(b); return b;
    }),
    createShaderModule: () => ({}),
    createComputePipelineAsync: async () => ({ getBindGroupLayout: () => ({}) }),
    createBindGroup: () => ({}),
    createCommandEncoder: () => ({ beginComputePass: () => ({
      setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {},
    }), copyBufferToBuffer() {}, finish: () => ({}) }),
  };
  vi.stubGlobal("navigator", { gpu: { requestAdapter: async () => ({ requestDevice: async () => device }) } });
  const column = new Uint32Array(65537);
  const data = { hour: column, origin: column, destination: column, fare: column, minutes: column, meters: column };
  return { device, buffers, data, failMap: () => rejectMap(Error("mapping failed")), lose: () => lose({ message: "test loss" }), complete: () => complete() };
}

test("reuses bounded allocations, submits once per block, rejects overlap and invalid ranges", async () => {
  const f = deviceFixture();
  const kernel = await createGpu();
  await expect(kernel.run(f.data, 0, 65537, ALL)).rejects.toThrow(/range/);
  await expect(kernel.run(f.data, 65537, 1, ALL)).rejects.toThrow(/columns/);
  const first = kernel.run(f.data, 1, 65536, ALL);
  await expect(kernel.run(f.data, 0, 1, ALL)).rejects.toThrow(/already running/);
  f.complete(); await first;
  const second = kernel.run(f.data, 0, 1, ALL);
  f.complete(); await second;
  expect(f.device.createBuffer).toHaveBeenCalledTimes(20);
  expect(f.device.queue.submit).toHaveBeenCalledTimes(2);
  expect(f.device.queue.writeBuffer.mock.calls[0][2].byteLength).toBe(262144);
  expect(f.buffers[9].unmap).toHaveBeenCalledTimes(2);
  kernel.dispose(); kernel.dispose();
  expect(f.device.destroy).toHaveBeenCalledOnce();
  for (const b of f.buffers) expect(b.destroy).toHaveBeenCalledOnce();
});

test.each(["loss", "dispose"])("%s interrupts pending readback and cleans all allocations", async action => {
  const f = deviceFixture();
  const kernel = await createGpu();
  const pending = kernel.run(f.data, 0, 1, ALL);
  const rejected = expect(pending).rejects.toThrow(action === "loss" ? /device lost/ : /disposed/);
  if (action === "loss") f.lose(); else kernel.dispose();
  await rejected;
  for (const b of f.buffers) expect(b.destroy).toHaveBeenCalledOnce();
  await expect(kernel.run(f.data, 0, 1, ALL)).rejects.toThrow();
});

test("device loss releases resident columns and rejects reuse during readback", async () => {
  const f = deviceFixture();
  const kernel = await createGpu();
  await kernel.prepare!(f.data);
  expect(kernel.counters!.residentBytes).toBe(65537*24);
  const rejected = expect(kernel.runBatch!(f.data, 0, 1, ALL)).rejects.toThrow(/device lost/);
  f.lose();
  await rejected;
  await expect(kernel.prepare!(f.data)).rejects.toThrow(/device lost/);
  kernel.dispose();
  expect(kernel.counters!.residentBytes).toBe(0);
  expect(kernel.counters!.inputBytes).toBe(65537*24);
  for (const buffer of f.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
});

test("resident columns upload once per worker dataset and evict same-length replacements", async () => {
  const f = deviceFixture();
  const kernel = await createGpu();
  await kernel.prepare!(f.data);
  const old = f.buffers.slice(20);
  expect(old).toHaveLength(6);
  await kernel.prepare!(f.data);
  expect(kernel.counters!.inputBytes).toBe(65537*24);
  const pending = kernel.runBatch!(f.data, 65536, 1, ALL);
  expect(Array.from(f.device.queue.writeBuffer.mock.calls.at(-1)![2]).at(-1)).toBe(65536);
  f.complete(); await pending;
  expect(kernel.counters!.inputBytes).toBe(65537*24);
  await kernel.prepare!({...f.data});
  expect(kernel.counters!.inputBytes).toBe(2*65537*24);
  for (const b of old) expect(b.destroy).toHaveBeenCalledOnce();
  kernel.dispose();
  for (const b of f.buffers) expect(b.destroy).toHaveBeenCalledOnce();
});

test("uses bounded slots when the storage binding limit is below one column", async () => {
  const f = deviceFixture();
  f.device.limits.maxStorageBufferBindingSize = 3*65536*4;
  const kernel = await createGpu();
  const col = new Uint32Array(3*65536+1);
  const data = {hour:col,origin:col,destination:col,meters:col,minutes:col,fare:col};
  await kernel.prepare!(data);
  expect(f.buffers).toHaveLength(20);
  expect(kernel.counters!.inputBytes).toBe(0);
  kernel.dispose();
});

test("allocator rejection releases resident buffers and streams only the requested range", async () => {
  const f = deviceFixture();
  Object.assign(f.device, {pushErrorScope: vi.fn(), popErrorScope: async () => ({message:"budget"})});
  const kernel = await createGpu();
  await kernel.prepare!(f.data);
  expect(kernel.counters?.residentBytes).toBe(0);
  expect(kernel.counters?.inputBytes).toBe(0);
  for (const buffer of f.buffers.slice(20)) expect(buffer.destroy).toHaveBeenCalledOnce();
  const pending = kernel.runBatch!(f.data,65536,1,ALL);
  f.complete(); await pending;
  expect(kernel.counters?.inputBytes).toBe(24);
  kernel.dispose();
  for (const buffer of f.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
});

test("large stages bypass residency even with permissive device limits", async () => {
  const f = deviceFixture();
  f.device.limits.maxBufferSize = f.device.limits.maxStorageBufferBindingSize = 1_000_000_000;
  const kernel = await createGpu();
  for (const length of [10_000_001,50_000_000,100_000_000]) {
    // No large allocation: only inspect eligibility, never execute a scan.
    await kernel.prepare!({...f.data, hour:{length} as Uint32Array});
  }
  expect(f.buffers).toHaveLength(20);
  expect(kernel.counters?.inputBytes).toBe(0);
  kernel.dispose();
});

test("disabled GPU instrumentation skips host clocks, timestamp queries and counters", async () => {
  const f = deviceFixture();
  const kernel = await createGpu(1, "off");
  const clock = vi.spyOn(performance, "now");
  try {
    await kernel.prepare!(f.data);
    const pending = kernel.runBatch!(f.data, 0, 1, ALL);
    f.complete();
    await pending;
    expect(clock).not.toHaveBeenCalled();
    expect(kernel.counters).toBeUndefined();
  } finally {
    clock.mockRestore();
    kernel.dispose();
  }
});

test("mapping rejection closes both occupied slots before further work", async () => {
  const f = deviceFixture();
  const kernel = await createGpu();
  const first = kernel.runBatch!(f.data, 0, 65536, ALL);
  const tail = kernel.runBatch!(f.data, 65536, 1, {...ALL,zone:2});
  const settled = Promise.allSettled([first,tail]);
  f.failMap();
  expect((await settled).map(r=>r.status)).toEqual(["rejected","rejected"]);
  await expect(kernel.runBatch!(f.data,0,1,ALL)).rejects.toThrow();
  expect(f.device.queue.submit).toHaveBeenCalledTimes(2);
  for (const b of f.buffers) expect(b.destroy).toHaveBeenCalledOnce();
});
