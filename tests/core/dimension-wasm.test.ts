import { expect, it, vi } from "vitest";
import { wasmSum } from "../../src/internal/dimension-wasm";

it.each([0, 1, 3, 4, 5, 15, 63, 64, 65, 255, 256, 257, 511, 512, 513, 16383, 16384])("sums %i elements from an offset view", length => {
  const values = new Float32Array(length + 2).fill(0.5);
  values[0] = 99;
  expect(wasmSum(values.subarray(1, length + 1))).toBe(length / 2);
});

it("uses four independent f32 lanes before horizontal reduction", () => {
  expect(wasmSum(new Float32Array([1e20, 1, 0, 0, -1e20]))).toBe(0);
  expect(wasmSum(new Float32Array([1e20, 1, 0, 0, -1e20, 0, 0, 0]))).toBe(1);
});

it("sums the typed view rather than invoking a user supplied iterator", () => {
  const buffer = new ArrayBuffer(24, { maxByteLength: 32 });
  const values = new Float32Array(buffer, 4);
  values.set([0.5, 1, 1.5, 2, 2.5]);
  Object.defineProperty(values, Symbol.iterator, {
    value: () => { throw new Error("iterate the raw view by index"); },
  });
  expect(wasmSum(values)).toBe(7.5);
  values[4] = NaN;
  expect(() => wasmSum(values)).toThrow(RangeError);
});

it("rejects oversized and nonfinite inputs", () => {
  expect(() => wasmSum(new Float32Array(16385))).toThrow(RangeError);
  for (const value of [NaN, Infinity, -Infinity]) {
    expect(() => wasmSum(new Float32Array([value]))).toThrow(RangeError);
  }
});

it("throws when WebAssembly is unavailable", () => {
  vi.stubGlobal("WebAssembly", undefined);
  try {
    expect(() => wasmSum(new Float32Array(4))).toThrow(/WebAssembly/);
  } finally {
    vi.unstubAllGlobals();
  }
});
it("rejects finite inputs whose SIMD sum overflows", () => {
  expect(() => wasmSum(Float32Array.of(3e38, 3e38))).toThrow(/finite/);
});

it('classifies a SIMD runtime trap as an accelerator failure for auto fallback', async () => {
  vi.resetModules();
  const { wasmSum: isolatedSum } = await import('../../src/internal/dimension-wasm');
  const { AcceleratorError } = await import('../../src/internal/dimension-error');
  const NativeInstance = WebAssembly.Instance;
  const spy = vi.spyOn(WebAssembly, 'Instance').mockImplementation(function (module: WebAssembly.Module) {
    const real = new NativeInstance(module);
    return { exports: { memory: real.exports.memory, sum: () => { throw new WebAssembly.RuntimeError('SIMD trap'); } } } as WebAssembly.Instance;
  });
  try { expect(() => isolatedSum(Float32Array.of(1))).toThrow(AcceleratorError); }
  finally { spy.mockRestore(); vi.resetModules(); }
});

it.each(["wasm", "auto"] as const)("captures large %s groups in bounded contiguous blocks", async backend => {
  const { dimensionTool } = await import("../../src/internal/dimension");
  const tool = dimensionTool<number>(() => {}, fn => fn());
  const group = tool.dimension(() => "A"), value = tool.measure(n => n);
  const rows = Array.from({ length: 65537 }, () => ({ __data__: 1 }));
  const Native = Float32Array;
  const lengths: number[] = [];
  vi.stubGlobal("Float32Array", new Proxy(Native, {
    construct(target, args) {
      const view = Reflect.construct(target, args) as Float32Array;
      if (typeof args[0] === "number") lengths.push(view.length);
      return view;
    },
  }));
  try {
    const result = await tool.aggregate(rows as never, group, value, { backend, precision: "f32", minRowsForWasm: 1 });
    expect(result.groups.get("A")).toBe(65537);
    expect(Math.max(...lengths)).toBe(16384);
    expect(lengths.length).toBeLessThan(25);
    const bytes = lengths.reduce((sum, n) => sum + n * 4, 0);
    expect(bytes).toBeGreaterThanOrEqual(4 * rows.length);
    expect(bytes).toBeLessThan(8 * rows.length);
  } finally { vi.unstubAllGlobals(); }
});
it("does not retain a previous full-page tail", () => {
  expect(wasmSum(new Float32Array(16384).fill(1))).toBe(16384);
  expect(wasmSum(Float32Array.of(7, -2, 1))).toBe(6);
});

it("preserves independent f32 lanes across a full page and scalar tail", () => {
  const input = new Float32Array(16383);
  const lanes = [0, 0, 0, 0];
  for (let i = 0; i < input.length; i++) input[i] = [1e10, 0.25, -1e10, 3, -7][i % 5];
  const end = input.length - input.length % 4;
  for (let i = 0; i < end; i++) lanes[i % 4] = Math.fround(lanes[i % 4] + input[i]);
  let expected = Math.fround(Math.fround(lanes[0] + lanes[1]) + Math.fround(lanes[2] + lanes[3]));
  for (let i = end; i < input.length; i++) expected = Math.fround(expected + input[i]);
  expect(wasmSum(input)).toBe(expected);
});
