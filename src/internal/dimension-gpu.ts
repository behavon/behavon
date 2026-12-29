import { AcceleratorError } from "./dimension-error.js";
const capacity = 256
export interface GpuTiming {
  writeMs: number; encodeMs: number; submitMs: number; mapMs: number; mergeMs: number;
  submissions: number; uploads: number; maps: number; uploadBytes: number; readbackBytes: number;
  /** Null when timestamp-query was not requested or is unsupported. */
  gpuMs: number | null;
}
const shader = `
@group(0) @binding(0) var<storage, read> values: array<f32>;
@group(0) @binding(1) var<storage, read_write> result: array<f32>;

var<workgroup> partials: array<f32, 64>;
@compute @workgroup_size(64)
fn main(@builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3<u32>) {
  var total = 0.0f;
  for (var i = lane; i < 256u; i += 64u) {
    total += values[group.x * 256u + i];
  }
  partials[lane] = total;
  workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride /= 2u) {
    if (lane < stride) {
      partials[lane] += partials[lane + stride];
    }
    workgroupBarrier();
  }
  if (lane == 0u) { result[group.x] = partials[0]; }
}

`

interface BufferHandle {
  destroy(): void
  mapAsync(mode: number): Promise<void>
  getMappedRange(): ArrayBuffer
  unmap(): void
}

interface Device {
  createQuerySet(options: { type: 'timestamp'; count: number }): { destroy(): void }
  limits?: { maxBufferSize: number; maxStorageBufferBindingSize: number; maxComputeWorkgroupsPerDimension: number }
  lost?: Promise<{ message: string }>
  destroy(): void
  createBuffer(options: { size: number; usage: number }): BufferHandle
  createShaderModule(options: { code: string }): object
  createComputePipelineAsync(options: {
    layout: 'auto'
    compute: { module: object; entryPoint: string }
  }): Promise<{ getBindGroupLayout(index: number): object }>
  createBindGroup(options: {
    layout: object
    entries: { binding: number; resource: { buffer: BufferHandle } }[]
  }): object
  createCommandEncoder(): {
    resolveQuerySet(query: object, first: number, count: number, buffer: BufferHandle, offset: number): void
    beginComputePass(options?: { timestampWrites: { querySet: object; beginningOfPassWriteIndex: number; endOfPassWriteIndex: number } }): {
      setPipeline(pipeline: object): void
      setBindGroup(index: number, group: object): void
      dispatchWorkgroups(count: number): void
      end(): void
    }
    copyBufferToBuffer(source: BufferHandle, offset: number, target: BufferHandle, start: number, size: number): void
    finish(): object
  }
  queue: {
    writeBuffer(buffer: BufferHandle, offset: number, data: Float32Array): void
    submit(commands: object[]): void
  }
  pushErrorScope(filter: 'validation'): void
  popErrorScope(): Promise<{ message: string } | null>
}

interface Gpu {
  requestAdapter(): Promise<{ features?: { has(feature: string): boolean }; requestDevice(options?: { requiredFeatures: string[] }): Promise<Device> } | null>
}


/** One aggregate owns reusable scratch: 527392 typed/device bytes at most,
 * including timestamp buffers and returned partials, independent of input size.
 * Each batch has at most 65536 rows. Caller-owned captured input is separate. */
export function createGpuSession(live: () => void = () => {}, timing?: GpuTiming, timestamp = false) {
  let device: Device | undefined;
  let pipeline: Awaited<ReturnType<Device['createComputePipelineAsync']>> | undefined;
  let loss: Promise<never> | undefined;
  let lost = false;
  let closed = false;
  let livenessFailure: unknown;
  let staging: Float32Array | undefined;
  let queries: { destroy(): void } | undefined;
  const buffers: BufferHandle[] = [];
  function check() {
    try { live(); } catch (error) { livenessFailure = error; throw error; }
    if (closed) throw new AcceleratorError('WebGPU session closed');
    if (lost) throw new AcceleratorError('WebGPU device lost');
  }
  async function operation<T>(action: () => T | Promise<T>): Promise<T> {
    check();
    let result: T;
    try {
      const pending = Promise.resolve(action());
      result = await (loss ? Promise.race([pending, loss]) : pending);
    } catch (error) {
      if (error === livenessFailure) throw error;
      live();
      if (error instanceof RangeError) throw error;
      throw new AcceleratorError(error instanceof Error ? error.message : String(error), { cause: error });
    }
    check();
    return result;
  }
  function close() {
    if (closed) return;
    closed = true;
    for (const buffer of buffers) buffer.destroy();
    queries?.destroy();
    device?.destroy();
  }
  return {
    close,
    async sum(values: Float32Array): Promise<number> {
      if (values.length > capacity) throw new RangeError('Expected at most 256 finite f32 values');
      return (await this.sumChunks(values.length ? [values] : []))[0] ?? 0;
    },
    async sumChunks(chunks: readonly Float32Array[]): Promise<Float32Array> {
      check();
      if (chunks.length > 256 || chunks.some(values => values.length > capacity || !values.every(Number.isFinite))) {
        throw new RangeError('Expected at most 256 chunks of 256 finite f32 values');
      }
      if (!chunks.length) return new Float32Array();
      const stagingStart = timing ? performance.now() : 0;
      staging ??= new Float32Array(capacity * 256);
      const captured = staging.subarray(0, capacity * chunks.length);
      captured.fill(0);
      chunks.forEach((values, index) => captured.set(values, index * capacity));
      if (timing) timing.writeMs += performance.now() - stagingStart;
      let scopeOpen = false;
      try {
        if (!device) {
          const gpu = (globalThis.navigator as unknown as { gpu?: Gpu } | undefined)?.gpu;
          const adapter = await operation(() => gpu?.requestAdapter());
          if (!adapter) throw new AcceleratorError('WebGPU adapter unavailable');
          // Record ownership before a disposal check so finally can release it.
          const timestamps = !!timing && timestamp && adapter.features?.has('timestamp-query');
          await operation(async () => { device = await adapter.requestDevice(timestamps ? { requiredFeatures: ['timestamp-query'] } : undefined); });
          const acquired = device!;
          if (acquired.lost) {
            loss = acquired.lost.then(info => {
              lost = true;
              throw new AcceleratorError('WebGPU device lost: ' + info.message);
            });
            void loss.catch(() => {});
          }
          pipeline = await operation(() => acquired.createComputePipelineAsync({
            layout: 'auto', compute: { module: acquired.createShaderModule({ code: shader }), entryPoint: 'main' },
          }));
          if (timestamps) await operation(() => { queries = acquired.createQuerySet({ type: 'timestamp', count: 2 }); });
        }
        const active = device!;
        const limits = active.limits;
        if (limits && (capacity * 256 * 4 > Math.min(limits.maxBufferSize, limits.maxStorageBufferBindingSize) ||
          chunks.length > limits.maxComputeWorkgroupsPerDimension)) {
          throw new AcceleratorError('WebGPU batch exceeds device limits');
        }
        const resultBytes = chunks.length * 4;
        const readback = await operation(() => {
          active.pushErrorScope('validation'); scopeOpen = true;
          if (!buffers.length) {
            buffers.push(active.createBuffer({ size: capacity * 256 * 4, usage: 0x80 | 0x08 }));
            buffers.push(active.createBuffer({ size: 256 * 4, usage: 0x80 | 0x04 }));
            buffers.push(active.createBuffer({ size: 256 * 4, usage: 0x01 | 0x08 }));
            if (queries) {
              buffers.push(active.createBuffer({ size: 16, usage: 0x200 | 0x04 }));
              buffers.push(active.createBuffer({ size: 16, usage: 0x01 | 0x08 }));
            }
          }
          const [input, output, readback] = buffers;
          let start = timing ? performance.now() : 0;
          active.queue.writeBuffer(input, 0, captured);
          if (timing) {
            timing.writeMs += performance.now() - start;
            timing.uploads++; timing.uploadBytes += captured.byteLength;
            start = performance.now();
          }
          const group = active.createBindGroup({ layout: pipeline!.getBindGroupLayout(0), entries: [
            { binding: 0, resource: { buffer: input } }, { binding: 1, resource: { buffer: output } },
          ] });
          const encoder = active.createCommandEncoder();
          const pass = encoder.beginComputePass(queries ? { timestampWrites: {
            querySet: queries, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1,
          } } : undefined);
          pass.setPipeline(pipeline!); pass.setBindGroup(0, group); pass.dispatchWorkgroups(chunks.length); pass.end();
          encoder.copyBufferToBuffer(output, 0, readback, 0, resultBytes);
          if (queries) {
            encoder.resolveQuerySet(queries, 0, 2, buffers[3], 0);
            encoder.copyBufferToBuffer(buffers[3], 0, buffers[4], 0, 16);
          }
          const commands = encoder.finish();
          if (timing) { timing.encodeMs += performance.now() - start; start = performance.now(); }
          check();
          active.queue.submit([commands]);
          if (timing) { timing.submitMs += performance.now() - start; timing.submissions++; }
          return readback;
        });
        const error = await operation(() => { scopeOpen = false; return active.popErrorScope(); });
        if (error) throw new AcceleratorError(error.message);
        let mapped = false, timestampMapped = false, abandoned = false;
        try {
          const start = timing ? performance.now() : 0;
          if (timing) { timing.maps++; timing.readbackBytes += resultBytes; }
          await operation(async () => {
            await readback.mapAsync(1);
            if (abandoned) readback.unmap();
            else mapped = true;
          });
          if (timing) timing.mapMs += performance.now() - start;
          const total = await operation(() => new Float32Array(readback.getMappedRange()).slice(0, chunks.length));
          if (!total.every(Number.isFinite)) throw new RangeError('Non-finite WebGPU sum');
          if (queries && timing) {
            const queryReadback = buffers[4];
            const start = performance.now();
            timing.maps++; timing.readbackBytes += 16;
            await operation(async () => {
              await queryReadback.mapAsync(1);
              if (abandoned) queryReadback.unmap();
              else timestampMapped = true;
            });
            timing.mapMs += performance.now() - start;
            const elapsed = await operation(() => {
              const stamps = new BigUint64Array(queryReadback.getMappedRange());
              // Zero is valid when browser privacy quantization rounds both stamps.
              if (stamps[1] < stamps[0]) throw new AcceleratorError('Invalid WebGPU timestamps');
              return Number(stamps[1] - stamps[0]) / 1e6;
            });
            timing.gpuMs = (timing.gpuMs ?? 0) + elapsed;
          }
          return total;
        } finally {
          abandoned = true;
          if (mapped) readback.unmap();
          if (timestampMapped) buffers[4].unmap();
        }
      } finally {
        // Do not block cleanup on an error scope belonging to a lost device.
        if (scopeOpen && device) void device.popErrorScope().catch(() => {});
      }
    },
  };
}

export async function gpuSum(values: Float32Array, live: () => void = () => {}): Promise<number> {
  const session = createGpuSession(live);
  try { return await session.sum(values); }
  finally { session.close(); }
}
