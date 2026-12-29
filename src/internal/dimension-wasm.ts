import { AcceleratorError } from "./dimension-error.js";
// Compile the following WAT with wat2wasm 1.0.39 (default options).
/*
(module
  (memory (export "memory") 1 1)
  (func (export "sum") (param $n i32) (result f32)
    (local $i i32) (local $lanes v128) (local $total f32)
    (loop $vectors
      (if (i32.le_u (i32.add (local.get $i) (i32.const 4)) (local.get $n))
        (then
          (local.set $lanes (f32x4.add (local.get $lanes)
            (v128.load (i32.mul (local.get $i) (i32.const 4)))))
          (local.set $i (i32.add (local.get $i) (i32.const 4)))
          (br $vectors))))
    (local.set $total (f32.add
      (f32.add (f32x4.extract_lane 0 (local.get $lanes))
               (f32x4.extract_lane 1 (local.get $lanes)))
      (f32.add (f32x4.extract_lane 2 (local.get $lanes))
               (f32x4.extract_lane 3 (local.get $lanes)))))
    (loop $tail
      (if (i32.lt_u (local.get $i) (local.get $n))
        (then
          (local.set $total (f32.add (local.get $total)
            (f32.load (i32.mul (local.get $i) (i32.const 4)))))
          (local.set $i (i32.add (local.get $i) (i32.const 1)))
          (br $tail))))
    (local.get $total)))
*/
const binary = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 6, 1, 96, 1, 127, 1, 125,
  3, 2, 1, 0, 5, 4, 1, 1, 1, 1, 7, 16, 2, 6, 109, 101,
  109, 111, 114, 121, 2, 0, 3, 115, 117, 109, 0, 0, 10, 109, 1, 107,
  3, 1, 127, 1, 123, 1, 125, 3, 64, 32, 1, 65, 4, 106, 32, 0,
  77, 4, 64, 32, 2, 32, 1, 65, 4, 108, 253, 0, 4, 0, 253, 228,
  1, 33, 2, 32, 1, 65, 4, 106, 33, 1, 12, 1, 11, 11, 32, 2,
  253, 31, 0, 32, 2, 253, 31, 1, 146, 32, 2, 253, 31, 2, 32, 2,
  253, 31, 3, 146, 146, 33, 3, 3, 64, 32, 1, 32, 0, 73, 4, 64,
  32, 3, 32, 1, 65, 4, 108, 42, 2, 0, 146, 33, 3, 32, 1, 65,
  1, 106, 33, 1, 12, 1, 11, 11, 32, 3, 11,
]);

function createKernel() {
  const module = new WebAssembly.Module(binary);
  const instance = new WebAssembly.Instance(module);
  const memory = instance.exports.memory as WebAssembly.Memory;
  return {
    // The existing length-driven SIMD loop can use the entire fixed page.
    input: new Float32Array(memory.buffer, 0, 16384),
    sum: instance.exports.sum as (length: number) => number,
  };
}

let kernel: ReturnType<typeof createKernel> | undefined;

export function wasmSum(values: Float32Array): number {
  if (values.length > 16384) throw new RangeError("Expected at most 16384 values");
  // GPU fallback may supply length-tracking views. Validate the same raw indexed
  // values that input.set copies, without their more expensive iterator.
  for (let i = 0, length = values.length; i < length; i++) {
    if (!Number.isFinite(values[i])) throw new RangeError("Expected finite values");
  }
  if (typeof WebAssembly === "undefined") throw new AcceleratorError("WebAssembly unavailable");
  try { kernel ??= createKernel(); }
  catch (error) { throw new AcceleratorError("WebAssembly initialization failed: " + String(error), { cause: error }); }
  kernel.input.set(values);
  let total: number;
  try { total = kernel.sum(values.length); }
  catch (error) {
    if (!(error instanceof WebAssembly.RuntimeError)) throw error;
    throw new AcceleratorError("WebAssembly execution failed: " + error.message, { cause: error });
  }
  if (!Number.isFinite(total)) throw new RangeError("Non-finite WebAssembly sum");
  return total;
}
