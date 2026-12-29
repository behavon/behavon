import { BLOCK, WORDS, type Kernel } from "./mobility-types";

// Regenerate the embedded SIMD module with scripts/mobility-wasm.mjs (optional temporary wabt).
const BINARY = new Uint8Array([0,97,115,109,1,0,0,0,1,16,2,96,2,127,127,0,96,7,127,127,127,127,127,127,127,0,3,3,2,0,1,5,4,1,1,25,25,7,16,2,6,109,101,109,111,114,121,2,0,3,114,117,110,0,1,10,230,8,2,30,1,1,127,65,224,128,224,0,32,0,65,2,116,106,33,2,32,2,32,2,40,2,0,32,1,106,54,2,0,11,196,8,14,1,127,1,127,1,127,1,123,1,123,1,123,1,123,1,123,1,123,1,123,1,123,1,127,1,127,1,127,65,224,128,224,0,65,0,65,168,14,252,11,0,65,240,128,224,0,65,127,54,2,0,2,64,3,64,32,7,32,0,79,13,1,32,7,65,2,116,33,8,32,8,65,0,106,253,0,4,0,33,10,32,8,65,144,128,16,106,253,0,4,0,33,11,32,8,65,160,128,32,106,253,0,4,0,33,12,32,8,65,176,128,48,106,253,0,4,0,33,13,32,8,65,192,128,192,0,106,253,0,4,0,33,14,32,8,65,208,128,208,0,106,253,0,4,0,33,15,32,10,32,10,253,251,1,67,0,0,192,65,253,19,253,231,1,253,249,1,65,24,253,17,253,181,1,253,177,1,33,16,32,10,65,160,5,253,17,253,64,65,1,253,17,253,78,33,17,32,1,253,17,65,127,253,17,253,55,32,11,32,1,253,17,253,55,253,80,32,16,32,2,253,17,253,64,253,78,32,16,32,3,253,17,253,58,253,78,32,4,253,17,65,127,253,17,253,55,32,17,32,4,253,17,253,55,253,80,253,78,32,15,32,5,253,17,253,64,253,78,32,15,32,6,253,17,253,62,253,78,253,164,1,33,9,32,7,65,0,106,32,0,73,32,9,65,1,113,65,0,71,113,4,64,32,13,253,27,0,33,18,32,11,253,27,0,33,19,32,10,253,27,0,33,20,65,0,65,1,16,0,65,1,32,18,16,0,65,2,32,14,253,27,0,16,0,65,3,32,15,253,27,0,16,0,65,240,128,224,0,32,18,65,240,128,224,0,40,2,0,32,18,65,240,128,224,0,40,2,0,73,27,54,2,0,65,244,128,224,0,32,18,65,244,128,224,0,40,2,0,32,18,65,244,128,224,0,40,2,0,75,27,54,2,0,65,6,32,19,106,65,1,16,0,65,22,32,20,65,168,1,112,106,65,1,16,0,65,190,1,32,19,65,16,108,32,12,253,27,0,106,106,65,1,16,0,65,190,3,32,18,65,232,7,110,106,65,1,16,0,65,200,3,32,17,253,27,0,106,65,1,16,0,11,32,7,65,1,106,32,0,73,32,9,65,2,113,65,0,71,113,4,64,32,13,253,27,1,33,18,32,11,253,27,1,33,19,32,10,253,27,1,33,20,65,0,65,1,16,0,65,1,32,18,16,0,65,2,32,14,253,27,1,16,0,65,3,32,15,253,27,1,16,0,65,240,128,224,0,32,18,65,240,128,224,0,40,2,0,32,18,65,240,128,224,0,40,2,0,73,27,54,2,0,65,244,128,224,0,32,18,65,244,128,224,0,40,2,0,32,18,65,244,128,224,0,40,2,0,75,27,54,2,0,65,6,32,19,106,65,1,16,0,65,22,32,20,65,168,1,112,106,65,1,16,0,65,190,1,32,19,65,16,108,32,12,253,27,1,106,106,65,1,16,0,65,190,3,32,18,65,232,7,110,106,65,1,16,0,65,200,3,32,17,253,27,1,106,65,1,16,0,11,32,7,65,2,106,32,0,73,32,9,65,4,113,65,0,71,113,4,64,32,13,253,27,2,33,18,32,11,253,27,2,33,19,32,10,253,27,2,33,20,65,0,65,1,16,0,65,1,32,18,16,0,65,2,32,14,253,27,2,16,0,65,3,32,15,253,27,2,16,0,65,240,128,224,0,32,18,65,240,128,224,0,40,2,0,32,18,65,240,128,224,0,40,2,0,73,27,54,2,0,65,244,128,224,0,32,18,65,244,128,224,0,40,2,0,32,18,65,244,128,224,0,40,2,0,75,27,54,2,0,65,6,32,19,106,65,1,16,0,65,22,32,20,65,168,1,112,106,65,1,16,0,65,190,1,32,19,65,16,108,32,12,253,27,2,106,106,65,1,16,0,65,190,3,32,18,65,232,7,110,106,65,1,16,0,65,200,3,32,17,253,27,2,106,65,1,16,0,11,32,7,65,3,106,32,0,73,32,9,65,8,113,65,0,71,113,4,64,32,13,253,27,3,33,18,32,11,253,27,3,33,19,32,10,253,27,3,33,20,65,0,65,1,16,0,65,1,32,18,16,0,65,2,32,14,253,27,3,16,0,65,3,32,15,253,27,3,16,0,65,240,128,224,0,32,18,65,240,128,224,0,40,2,0,32,18,65,240,128,224,0,40,2,0,73,27,54,2,0,65,244,128,224,0,32,18,65,244,128,224,0,40,2,0,32,18,65,244,128,224,0,40,2,0,75,27,54,2,0,65,6,32,19,106,65,1,16,0,65,22,32,20,65,168,1,112,106,65,1,16,0,65,190,1,32,19,65,16,108,32,12,253,27,3,106,106,65,1,16,0,65,190,3,32,18,65,232,7,110,106,65,1,16,0,65,200,3,32,17,253,27,3,106,65,1,16,0,11,32,7,65,4,106,33,7,12,0,11,11,11]);
const KEYS = ["hour", "origin", "destination", "fare", "minutes", "meters"] as const;
const STRIDE = BLOCK * 4 + 16; // padding permits a final unaligned four-lane load
const OUTPUT = STRIDE * 6;

/** Example-only integer SIMD filter and 458-word block accumulator.
 * Copies each input column once per block; no whole-dataset mirror or memory.grow.
 * Fixed 25-page workspace (1,638,400 bytes), including a reused 1,832-byte result.
 * Consume the returned view before the next run; it shares this kernel's workspace.
 * Inputs use mobility-types' bounded synthetic domain; block sums fit uint32.
 * Requires WASM SIMD: instantiation failure propagates to the caller's backend policy.
 */
export function createWasm(): Kernel {
  let instance: WebAssembly.Instance | undefined = new WebAssembly.Instance(new WebAssembly.Module(BINARY));
  let memory: Uint8Array | undefined = new Uint8Array((instance.exports.memory as WebAssembly.Memory).buffer);
  let output: Uint32Array | undefined = new Uint32Array(memory.buffer, OUTPUT, WORDS);
  const counters = { writes:0, submissions:0, reads:0, copyMs:0, computeMs:0 };
  return {
    counters,
    run(data, offset, length, query) {
      if (!instance || !memory || !output) throw new Error("WASM kernel disposed");
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 0 || length > BLOCK ||
          KEYS.some(key => offset + length > data[key].length)) throw new RangeError("Invalid WASM block range");
      // Reuse fixed column slots; only current rows are copied and tail lanes are masked.
      const beforeCopy = performance.now();
      KEYS.forEach((key, column) => memory!.set(new Uint8Array(data[key].buffer,
        data[key].byteOffset + offset * 4, length * 4), column * STRIDE));
      const beforeRun = performance.now();
      counters.writes += 6;
      counters.copyMs += beforeRun - beforeCopy;
      const run = instance.exports.run as (n: number, zone: number, from: number, to: number, period: number, min: number, max: number) => void;
      run(length, query.zone, query.from, query.to, query.period, query.minMeters, query.maxMeters);
      counters.computeMs += performance.now() - beforeRun;
      return output;
    },
    dispose() { instance = undefined; memory = undefined; output = undefined; },
  };
}
