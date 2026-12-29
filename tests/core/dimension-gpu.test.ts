import { fakeGpu } from "./dimension-gpu-fixture";
import { afterEach, expect, it, vi } from 'vitest'
import { createGpuSession, gpuSum } from '../../src/internal/dimension-gpu'
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

afterEach(() => vi.unstubAllGlobals())

it('batches independent lane trees and preserves their order and padded tails', async () => {
  const gpu = fakeGpu();
  const session = createGpuSession();
  try {
    const partials = await session.sumChunks([Float32Array.of(1e20, 1, -1e20), Float32Array.of(17), Float32Array.of(-3, 2)]);
    expect([...partials]).toEqual([1, 17, -1]);
    expect(gpu.device.queue.submit).toHaveBeenCalledTimes(1);
    expect(gpu.buffers[2].unmap).toHaveBeenCalledTimes(1);
    await expect(session.sumChunks(Array.from({ length: 257 }, () => Float32Array.of(1)))).rejects.toThrow(RangeError);
    expect(gpu.device.queue.submit).toHaveBeenCalledTimes(1);
  } finally { session.close(); }
});

it('rejects a batch above device limits before allocating or submitting', async () => {
  const gpu = fakeGpu();
  Object.assign(gpu.device, { limits: { maxBufferSize: 1024, maxStorageBufferBindingSize: 1024, maxComputeWorkgroupsPerDimension: 1 } });
  const session = createGpuSession();
  try {
    await expect(session.sumChunks([Float32Array.of(1), Float32Array.of(2)])).rejects.toThrow(/device limits/);
    expect(gpu.buffers).toHaveLength(0);
    expect(gpu.device.queue.submit).not.toHaveBeenCalled();
  } finally { session.close(); }
  expect(gpu.device.destroy).toHaveBeenCalledTimes(1);
});

it('models the shader lane tree with f32 rounding in the device fixture', async () => {
  const gpu = fakeGpu();
  // Lanes 0 and 2 cancel before lane 1 is added by the final tree step.
  // A sequential JS sum instead loses the 1 and returns zero.
  await expect(gpuSum(Float32Array.of(1e20, 1, -1e20))).resolves.toBe(1);
  expect(gpu.device.queue.submit).toHaveBeenCalledTimes(1);
});

it.each(['device', 'pipeline', 'submit'] as const)('stops disposed work at %s and releases acquired resources', async stage => {
  let disposed = false;
  const destroy = vi.fn();
  const device = {
    destroy: vi.fn(),
    createBuffer: () => ({ destroy, mapAsync: async () => { throw new Error('unexpected readback'); } }),
    createShaderModule: vi.fn(),
    createComputePipelineAsync: async () => {
      if (stage === 'pipeline') disposed = true;
      return { getBindGroupLayout: vi.fn() };
    },
    pushErrorScope: vi.fn(), popErrorScope: async () => null,
    createBindGroup: vi.fn(),
    createCommandEncoder: () => ({
      beginComputePass: () => ({ setPipeline: vi.fn(), setBindGroup: vi.fn(), dispatchWorkgroups: vi.fn(), end: vi.fn() }),
      copyBufferToBuffer: vi.fn(),
      finish: () => { if (stage === 'submit') disposed = true; return {}; },
    }),
    queue: { writeBuffer: vi.fn(), submit: vi.fn() },
  };
  vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => ({ requestDevice: async () => {
    if (stage === 'device') disposed = true;
    return device;
  } }) } });
  await expect(gpuSum(Float32Array.of(1), () => { if (disposed) throw new Error('disposed'); })).rejects.toThrow('disposed');
  expect(device.queue.submit).not.toHaveBeenCalled();
  expect(device.destroy).toHaveBeenCalledTimes(1);
  expect(destroy).toHaveBeenCalledTimes(stage === 'submit' ? 3 : 0);
});

it('validates before requesting a device and skips empty work', async () => {
  vi.stubGlobal('navigator', {})
  await expect(gpuSum(new Float32Array())).resolves.toBe(0)
  await expect(gpuSum(new Float32Array(257))).rejects.toThrow(RangeError)
  for (const value of [NaN, Infinity, -Infinity]) {
    await expect(gpuSum(Float32Array.of(value))).rejects.toThrow(RangeError)
  }
  await expect(gpuSum(Float32Array.of(1))).rejects.toThrow('WebGPU')
})

it('captures input before adapter acquisition and releases resources after failed readback', async () => {
  const values = Float32Array.of(1);
  let uploaded: number[] = [];
  const destroy = vi.fn()
  const device = {
    destroy: vi.fn(),
    createBuffer: () => ({ destroy, mapAsync: () => Promise.reject(new Error('lost')) }),
    createShaderModule: vi.fn(),
    createComputePipelineAsync: async () => ({ getBindGroupLayout: vi.fn() }),
    pushErrorScope: vi.fn(),
    popErrorScope: async () => null,
    createBindGroup: vi.fn(),
    createCommandEncoder: () => ({
      beginComputePass: () => ({
        setPipeline: vi.fn(), setBindGroup: vi.fn(), dispatchWorkgroups: vi.fn(), end: vi.fn(),
      }),
      copyBufferToBuffer: vi.fn(),
      finish: vi.fn(),
    }),
    queue: { writeBuffer: (_buffer: unknown, _offset: number, data: Float32Array) => { uploaded = Array.from(data); }, submit: vi.fn() },
  }
  vi.stubGlobal('navigator', {
    gpu: { requestAdapter: async () => { values[0] = 99; return { requestDevice: async () => device }; } },
  })
  await expect(gpuSum(values)).rejects.toThrow('lost')
  expect(uploaded).toEqual([1, ...new Array(255).fill(0)])
  expect(device.queue.submit).toHaveBeenCalledTimes(1)
  expect(destroy).toHaveBeenCalledTimes(3)
  expect(device.destroy).toHaveBeenCalledTimes(1)
})

it.runIf('gpu' in (globalThis.navigator ?? {}))('sums on WebGPU', async () => {
  for (const size of [1, 63, 64, 65, 256]) {
    await expect(gpuSum(new Float32Array(size).fill(0.5))).resolves.toBe(size / 2)
  }
  await expect(gpuSum(Float32Array.of(-2, 5, 1))).resolves.toBe(4)
})

it('rejects device loss while map is pending and destroys every resource', async () => {
  const gpu = fakeGpu({ stallMap: true });
  const pending = gpuSum(Float32Array.of(1));
  const assertion = expect(pending).rejects.toThrow(/lost/);
  await vi.waitFor(() => expect(gpu.device.queue.submit).toHaveBeenCalledTimes(1));
  gpu.lose({ message: 'device lost' });
  await assertion;
  expect(gpu.device.destroy).toHaveBeenCalledTimes(1);
  for (const buffer of gpu.buffers) expect(buffer.destroy).toHaveBeenCalledTimes(1);
});

it('rejects disposal completed during mapping and unmaps readback', async () => {
  const gpu = fakeGpu({ stallMap: true });
  let disposed = false;
  const pending = gpuSum(Float32Array.of(1), () => {
    if (disposed) throw new Error('disposed');
  });
  const assertion = expect(pending).rejects.toThrow('disposed');
  await gpu.mapping;
  expect(gpu.buffers).toHaveLength(3);
  expect(gpu.device.queue.submit).toHaveBeenCalledTimes(1);
  disposed = true;
  gpu.finishMap();
  await assertion;
  expect(gpu.buffers[2].unmap).toHaveBeenCalledTimes(1);
  for (const buffer of gpu.buffers) expect(buffer.destroy).toHaveBeenCalledTimes(1);
  expect(gpu.device.destroy).toHaveBeenCalledTimes(1);
});

it('detects an in-memory negative control with mapping cleanup removed', async () => {
  // Execute the same source with only the cleanup side effect removed; no disk mutation.
  const source = readFileSync(new URL('../../src/internal/dimension-gpu.ts', import.meta.url), 'utf8');
  const javascript = stripTypeScriptTypes(source)
    .replace(/import \{ AcceleratorError \} from [^;]+;/, 'class AcceleratorError extends Error {}')
    .replace('if (mapped) readback.unmap();', 'if (mapped) {}');
  expect(javascript).not.toContain('if (mapped) readback.unmap();');
  const mutated = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`);
  const gpu = fakeGpu({ stallMap: true });
  let disposed = false;
  const pending = mutated.gpuSum(Float32Array.of(1), () => { if (disposed) throw Error('disposed'); });
  const rejected = expect(pending).rejects.toThrow('disposed');
  await gpu.mapping;
  disposed = true;
  gpu.finishMap();
  await rejected;
  expect(() => expect(gpu.buffers[2].unmap).toHaveBeenCalledTimes(1)).toThrow();
});


it('unmaps a late mapping completion after device loss has rejected the call', async () => {
  const gpu = fakeGpu();
  let finishMap!: () => void;
  const original = gpu.device.createBuffer;
  gpu.device.createBuffer = options => {
    const buffer = original(options);
    buffer.mapAsync = () => new Promise<void>(resolve => { finishMap = resolve; });
    return buffer;
  };
  const pending = gpuSum(Float32Array.of(1));
  const assertion = expect(pending).rejects.toThrow(/lost/);
  await vi.waitFor(() => expect(finishMap).toBeTypeOf('function'));
  gpu.lose({ message: 'device lost' });
  await assertion;
  finishMap();
  await vi.waitFor(() => expect(gpu.buffers[2].unmap).toHaveBeenCalledTimes(1));
  for (const buffer of gpu.buffers) expect(buffer.destroy).toHaveBeenCalledTimes(1);
});

it('rejects device loss while pipeline compilation is pending', async () => {
  const gpu = fakeGpu();
  gpu.device.createComputePipelineAsync.mockImplementation(() => new Promise(() => {}));
  const pending = gpuSum(Float32Array.of(1));
  const assertion = expect(pending).rejects.toThrow(/lost/);
  await vi.waitFor(() => expect(gpu.device.createComputePipelineAsync).toHaveBeenCalledTimes(1));
  gpu.lose({ message: 'compilation lost' });
  await assertion;
  expect(gpu.device.destroy).toHaveBeenCalledTimes(1);
  expect(gpu.buffers).toHaveLength(0);
});

it('stops at adapter completion after cancellation without acquiring a device', async () => {
  const gpu = fakeGpu();
  let disposed = false;
  gpu.requestAdapter.mockImplementation(async () => { disposed = true; return { requestDevice: gpu.requestDevice }; });
  await expect(gpuSum(Float32Array.of(1), () => { if (disposed) throw new Error('cancelled'); })).rejects.toThrow('cancelled');
  expect(gpu.requestDevice).not.toHaveBeenCalled();
});

it('requests optional timestamps and reports nanoseconds as device milliseconds', async () => {
  const gpu = fakeGpu();
  const adapter = Object.assign(await gpu.requestAdapter(), { features: new Set(['timestamp-query']) });
  gpu.requestAdapter.mockResolvedValue(adapter);
  const query = { destroy: vi.fn() };
  Object.assign(gpu.device, { createQuerySet: vi.fn(() => query) });
  const original = gpu.device.createCommandEncoder;
  const passes: unknown[] = [];
  gpu.device.createCommandEncoder = () => {
    const encoder = original();
    return Object.assign(encoder, {
      beginComputePass: (descriptor?: unknown) => { passes.push(descriptor); return encoderPass(); },
      resolveQuerySet: (_query: unknown, _first: number, _count: number, buffer: { data: Float32Array }) => {
        new BigUint64Array(buffer.data.buffer).set([1000000n, 3500000n]);
      },
    });
    function encoderPass() { return { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} }; }
  };
  const timing = { writeMs: 0, encodeMs: 0, submitMs: 0, mapMs: 0, mergeMs: 0, submissions: 0, uploads: 0, maps: 0, uploadBytes: 0, readbackBytes: 0, gpuMs: null as number | null };
  const session = createGpuSession(() => {}, timing, true);
  try {
    expect([...(await session.sumChunks([Float32Array.of(17), Float32Array.of(-3, 2)]))]).toEqual([17, -1]);
    expect(timing.gpuMs).toBe(2.5);
    expect(timing.maps).toBe(2);
    expect(timing.readbackBytes).toBe(24);
    expect(gpu.requestDevice).toHaveBeenCalledWith({ requiredFeatures: ['timestamp-query'] });
    expect(passes[0]).toMatchObject({ timestampWrites: { querySet: query, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } });
  } finally { session.close(); }
  expect(query.destroy).toHaveBeenCalledTimes(1);
  for (const buffer of gpu.buffers) expect(buffer.destroy).toHaveBeenCalledTimes(1);
});

it('owns timestamp queries before a liveness check can reject acquisition', async () => {
  const gpu = fakeGpu();
  gpu.requestAdapter.mockResolvedValue(Object.assign(await gpu.requestAdapter(), { features: new Set(['timestamp-query']) }));
  let disposed = false;
  const query = { destroy: vi.fn() };
  Object.assign(gpu.device, { createQuerySet: () => { disposed = true; return query; } });
  const timing = { writeMs: 0, encodeMs: 0, submitMs: 0, mapMs: 0, mergeMs: 0, submissions: 0, uploads: 0, maps: 0, uploadBytes: 0, readbackBytes: 0, gpuMs: null };
  const session = createGpuSession(() => { if (disposed) throw Error('disposed'); }, timing, true);
  try { await expect(session.sum(Float32Array.of(1))).rejects.toThrow('disposed'); }
  finally { session.close(); }
  expect(query.destroy).toHaveBeenCalledTimes(1);
  expect(gpu.device.destroy).toHaveBeenCalledTimes(1);
});

it('unmaps a late timestamp mapping after loss without leaking query resources', async () => {
  const gpu = fakeGpu();
  gpu.requestAdapter.mockResolvedValue(Object.assign(await gpu.requestAdapter(), { features: new Set(['timestamp-query']) }));
  const query = { destroy: vi.fn() };
  Object.assign(gpu.device, { createQuerySet: () => query });
  const encoder = gpu.device.createCommandEncoder;
  gpu.device.createCommandEncoder = () => Object.assign(encoder(), { resolveQuerySet() {} });
  let complete!: () => void;
  const create = gpu.device.createBuffer;
  gpu.device.createBuffer = options => {
    const buffer = create(options);
    if (gpu.buffers.length === 5) buffer.mapAsync = () => new Promise<void>(resolve => { complete = resolve; });
    return buffer;
  };
  const timing = { writeMs: 0, encodeMs: 0, submitMs: 0, mapMs: 0, mergeMs: 0, submissions: 0, uploads: 0, maps: 0, uploadBytes: 0, readbackBytes: 0, gpuMs: null };
  const session = createGpuSession(() => {}, timing, true);
  const pending = session.sum(Float32Array.of(17));
  const rejected = expect(pending).rejects.toThrow(/lost/);
  await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
  gpu.lose({ message: 'timestamp mapping lost' });
  await rejected;
  session.close();
  complete();
  await vi.waitFor(() => expect(gpu.buffers[4].unmap).toHaveBeenCalledTimes(1));
  expect(gpu.buffers[2].unmap).toHaveBeenCalledTimes(1);
  expect(query.destroy).toHaveBeenCalledTimes(1);
  for (const buffer of gpu.buffers) expect(buffer.destroy).toHaveBeenCalledTimes(1);
});

it('classifies timestamp readback errors for automatic accelerator fallback', async () => {
  const { AcceleratorError } = await import('../../src/internal/dimension-error');
  const gpu = fakeGpu();
  gpu.requestAdapter.mockResolvedValue(Object.assign(await gpu.requestAdapter(), { features: new Set(['timestamp-query']) }));
  Object.assign(gpu.device, { createQuerySet: () => ({ destroy() {} }) });
  const encoder = gpu.device.createCommandEncoder;
  gpu.device.createCommandEncoder = () => Object.assign(encoder(), { resolveQuerySet() {} });
  const create = gpu.device.createBuffer;
  gpu.device.createBuffer = options => {
    const buffer = create(options);
    if (gpu.buffers.length === 5) buffer.getMappedRange = () => { throw Error('timestamp readback unavailable'); };
    return buffer;
  };
  const timing = { writeMs: 0, encodeMs: 0, submitMs: 0, mapMs: 0, mergeMs: 0, submissions: 0, uploads: 0, maps: 0, uploadBytes: 0, readbackBytes: 0, gpuMs: null };
  const session = createGpuSession(() => {}, timing, true);
  try { await expect(session.sum(Float32Array.of(17))).rejects.toBeInstanceOf(AcceleratorError); }
  finally { session.close(); }
  expect(gpu.buffers[4].unmap).toHaveBeenCalledTimes(1);
});
