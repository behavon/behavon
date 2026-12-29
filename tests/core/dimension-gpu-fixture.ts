import { vi } from 'vitest';

export function fakeGpu(options: { failMap?: boolean; stallMap?: boolean } = {}) {
  let enteredMap!: () => void, finishMap!: () => void;
  const mapping = new Promise<void>(resolve => { enteredMap = resolve; });
  const mapCompletion = new Promise<void>(resolve => { finishMap = resolve; });
  let lose!: (info: { message: string }) => void;
  const lost = new Promise<{ message: string }>(resolve => { lose = resolve; });
  const buffers: { data: Float32Array; destroy: ReturnType<typeof vi.fn>; unmap: ReturnType<typeof vi.fn> }[] = [];
  const device = {
    lost, destroy: vi.fn(),
    createBuffer: ({ size }: { size: number }) => {
      const buffer = { data: new Float32Array(size / 4), destroy: vi.fn(), unmap: vi.fn(),
        mapAsync: async () => {
          enteredMap();
          if (options.failMap) throw new Error('readback unavailable');
          if (options.stallMap) await mapCompletion;
        }, getMappedRange: () => buffer.data.buffer };
      buffers.push(buffer); return buffer;
    },
    createShaderModule: vi.fn(),
    createComputePipelineAsync: vi.fn(async () => ({ getBindGroupLayout: () => ({}) })),
    pushErrorScope: vi.fn(), popErrorScope: vi.fn(async () => null), createBindGroup: vi.fn(),
    createCommandEncoder: () => ({
      beginComputePass: () => ({ setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} }),
      copyBufferToBuffer: (source: typeof buffers[number], _offset: number, target: typeof buffers[number]) => {
        target.data.set(source.data);
      }, finish: () => ({}),
    }),
    queue: {
      writeBuffer: (buffer: typeof buffers[number], _offset: number, values: Float32Array) => {
        buffer.data.set(values);
        // Simulate only the external device boundary; product routing/capture stays real.
        for (let base = 0; base < values.length; base += 256) {
          const lanes = new Float32Array(64);
          for (let lane = 0; lane < 64; lane++) {
            for (let index = lane; index < 256; index += 64) {
              lanes[lane] = Math.fround(lanes[lane] + (values[base + index] ?? 0));
            }
          }
          for (let stride = 32; stride > 0; stride >>= 1) {
            for (let lane = 0; lane < stride; lane++) {
              lanes[lane] = Math.fround(lanes[lane] + lanes[lane + stride]);
            }
          }
          buffers[buffers.indexOf(buffer) + 1].data[base / 256] = lanes[0];
        }
      }, submit: vi.fn(),
    },
  };
  const requestDevice = vi.fn(async () => device);
  const requestAdapter = vi.fn(async () => ({ requestDevice }));
  vi.stubGlobal('navigator', { gpu: { requestAdapter } });
  return { device, buffers, requestAdapter, requestDevice, lose, mapping, finishMap };
}
