import Behavon from '../src/index.ts';
import { gpuSum } from '../src/internal/dimension-gpu.ts';

export async function runGpuProbe(negativeControl) {
  if (!navigator.gpu) throw Error('WebGPU unavailable (required hardware run)');
  const original = navigator.gpu.requestAdapter.bind(navigator.gpu);
  let submits = 0, uploads = 0, maps = 0, uploadBytes = 0, adapterInfo;
  let publicPhase = false, cancelOnMap;
  let devicesDestroyed = 0, buffersDestroyed = 0, unmaps = 0;
  navigator.gpu.requestAdapter = async (...args) => {
    const adapter = await original(...args);
    if (!adapter) throw Error('WebGPU adapter unavailable');
    const info = adapter.info;
    adapterInfo = { vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description };
    if (adapter.isFallbackAdapter) throw Error('Fallback adapter is not hardware evidence');
    const requestDevice = adapter.requestDevice.bind(adapter);
    adapter.requestDevice = async (...options) => {
      const device = await requestDevice(...options);
      const destroyDevice = device.destroy.bind(device);
      device.destroy = () => { devicesDestroyed++; return destroyDevice(); };
      if (negativeControl && (!negativeControl.startsWith('public-') || publicPhase)) {
        const createShaderModule = device.createShaderModule.bind(device);
        device.createShaderModule = descriptor => {
          const replacement = negativeControl.endsWith('omit') ? 'if (i < 128u) { total += values[group.x * 256u + i]; }'
            : 'total += values[group.x * 256u + i]; if (i >= 128u) { total += values[group.x * 256u + i]; }';
          const code = descriptor.code.replace('total += values[group.x * 256u + i];', replacement);
          if (code === descriptor.code) throw Error('Lane negative control was not applied');
          return createShaderModule({ ...descriptor, code });
        };
      }
      const write = device.queue.writeBuffer.bind(device.queue);
      device.queue.writeBuffer = (buffer, offset, data, ...rest) => {
        uploads++; uploadBytes += data.byteLength; return write(buffer, offset, data, ...rest);
      };
      const createBuffer = device.createBuffer.bind(device);
      device.createBuffer = descriptor => {
        const buffer = createBuffer(descriptor);
        const map = buffer.mapAsync.bind(buffer);
        buffer.mapAsync = (...args) => { maps++; const pending = map(...args); cancelOnMap?.(); return pending; };
        const destroy = buffer.destroy.bind(buffer), unmap = buffer.unmap.bind(buffer);
        buffer.destroy = () => { buffersDestroyed++; return destroy(); };
        buffer.unmap = () => { unmaps++; return unmap(); };
        return buffer;
      };
      const submit = device.queue.submit.bind(device.queue);
      device.queue.submit = (...commands) => { submits++; return submit(...commands); };
      return device;
    };
    return adapter;
  };
  try {
    const totals = [];
    for (const size of [1, 63, 64, 65, 256]) totals.push(await gpuSum(new Float32Array(size).fill(0.5)));
    totals.push(await gpuSum(Float32Array.of(-2, 5, 1)));
    for (const size of [129, 193, 256]) {
      const values = new Float32Array(size);
      values[128] = 17;
      if (size > 192) values[192] = -3;
      if (size > 255) values[255] = 2;
      totals.push(await gpuSum(values));
    }
    // Hand-derived lane-tree result: lanes 0 and 2 cancel before lane 1.
    totals.push(await gpuSum(Float32Array.of(1e20, 1, -1e20)));
    let tool;
    function Model() { tool = Behavon.useSelection(); return tool; }
    const model = Behavon.createModel(Model, undefined);
    let disposed = false;
    publicPhase = true;
    try {
      const before = { submits, uploads, maps, uploadBytes };
      const started = performance.now();
      const result = await tool.aggregate(tool.select(new Array(65537).fill(0.5)),
        tool.dimension(() => 'all'), tool.measure(value => value), { backend: 'webgpu', precision: 'f32' });
      const aggregate = { backend: result.backend, total: result.groups.get('all'), milliseconds: performance.now() - started,
        submits: submits - before.submits, uploads: uploads - before.uploads, maps: maps - before.maps, uploadBytes: uploadBytes - before.uploadBytes };
      const groupedInput = Array.from({ length: 129 }, (_, i) => ({ group: 0, value: i === 128 ? 17 : 0 }));
      for (let i = 1; i <= 256; i++) groupedInput.push({ group: i, value: i });
      const groupStart = { submits, maps };
      const grouped = await tool.aggregate(tool.select(groupedInput), tool.dimension(row => row.group), tool.measure(row => row.value),
        { backend: 'webgpu', precision: 'f32' });
      const publicGroups = { backend: grouped.backend, totals: [...grouped.groups.values()], submits: submits - groupStart.submits, maps: maps - groupStart.maps };
      const timings = [];
      // Fixed input, on/off measurements; no performance speedup assertion.
      for (const timing of [false, true, 'timestamp']) {
        const counters = { submits, uploads, maps, uploadBytes };
        const start = performance.now();
        const measured = await tool.aggregate(tool.select(groupedInput), tool.dimension(row => row.group), tool.measure(row => row.value),
          { backend: 'webgpu', precision: 'f32', timing });
        timings.push({ mode: timing, milliseconds: performance.now() - start, stages: measured.timing ?? null,
          submits: submits - counters.submits, uploads: uploads - counters.uploads,
          maps: maps - counters.maps, uploadBytes: uploadBytes - counters.uploadBytes });
      }
      const cleanupStart = { devicesDestroyed, buffersDestroyed, unmaps };
      cancelOnMap = () => { disposed = true; model.dispose(); };
      let rejected = false;
      try {
        await tool.aggregate(tool.select([1]), tool.dimension(() => 'disposed'), tool.measure(value => value), { backend: 'webgpu', precision: 'f32' });
      } catch (error) {
        if (!disposed || !/dispos|stale|requires a live Model instance/i.test(error.message)) throw error;
        rejected = true;
      } finally { cancelOnMap = undefined; }
      return { adapter: adapterInfo, submits, totals,
        aggregate, publicGroups, timings,
        lifetime: { rejected, devices: devicesDestroyed - cleanupStart.devicesDestroyed,
          buffers: buffersDestroyed - cleanupStart.buffersDestroyed, unmaps: unmaps - cleanupStart.unmaps } };
    } finally { if (!disposed) model.dispose(); }
  } finally { navigator.gpu.requestAdapter = original; }
}
