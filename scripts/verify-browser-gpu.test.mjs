import { test } from 'node:test';
import assert from 'node:assert/strict';

const timings = [false,true,'timestamp'].map(mode => ({
  mode, milliseconds: 1, submits: 2, uploads: 2, maps: 2, uploadBytes: 263168,
  stages: mode ? { writeMs:0, encodeMs:0, submitMs:0, mapMs:0, mergeMs:0, gpuMs:null,
    submissions:2, uploads:2, maps:2, uploadBytes:263168, readbackBytes:1028 } : null
}));

test('required hardware evidence rejects fallback, missing submits and wrong late lanes', async () => {
  const { assertGpuEvidence } = await import('./verify-browser-gpu.mjs');
  const evidence = { timings, adapter: { vendor: 'intel', architecture: 'gen-12lp', device: 'hardware' },
    submits: 12, totals: [0.5, 31.5, 32, 32.5, 128, 4, 17, 14, 16, 1],
    publicGroups: { backend: 'webgpu', totals: [17, ...Array.from({ length: 256 }, (_, i) => i + 1)], submits: 2, maps: 2 },
    lifetime: { rejected: true, devices: 1, buffers: 3, unmaps: 1 },
    aggregate: { backend: 'webgpu', total: 32768.5, submits: 2, uploads: 2, maps: 2, uploadBytes: 263168 } };
  assert.doesNotThrow(() => assertGpuEvidence(evidence));
  for (const patch of [ { aggregate: { backend: 'webgpu', total: 32768.5, submits: 257, uploads: 257, maps: 257, uploadBytes: 263168 } }, { submits: 0 }, { submits: 11 }, { aggregate: { backend: 'js', total: 32768.5 } },
    { adapter: { device: 'SwiftShader' } }, { adapter: {} },
    { totals: [0.5, 31.5, 32, 32.5, 128, 4, 0, 0, 0] },
    { totals: [0.5, 31.5, 32, 32.5, 128, 4, 34, 28, 32, 1] },
    { totals: [0.5, 31.5, 32, 32.5, 128, 4, 17, 14, 16, 0] } ]) {
    assert.throws(() => assertGpuEvidence({ ...evidence, ...patch }));
  }
});

test('public controls require grouped totals, batching and lifetime evidence', async () => {
  const { assertGpuEvidence } = await import('./verify-browser-gpu.mjs');
  const evidence = { timings, adapter: { vendor: 'intel' }, submits: 20,
    totals: [0.5, 31.5, 32, 32.5, 128, 4, 17, 14, 16, 1],
    aggregate: { backend: 'webgpu', total: 32768.5, submits: 2, uploads: 2, maps: 2, uploadBytes: 263168 },
    publicGroups: { backend: 'webgpu', totals: [17, ...Array.from({ length: 256 }, (_, i) => i + 1)], submits: 2, maps: 2 },
    lifetime: { rejected: true, devices: 1, buffers: 3, unmaps: 1 },
  };
  assert.doesNotThrow(() => assertGpuEvidence(evidence));
  for (const patch of [ { timings: undefined }, { timings: timings.slice(1) },
    { timings: timings.map(t=>({...t,milliseconds:NaN})) },
    { timings: timings.map(t=>({...t,maps:0})) },
    { timings: timings.map(t=>({...t,stages:t.stages && {...t.stages,mapMs:-1}})) },
    { publicGroups: undefined },
    { publicGroups: { ...evidence.publicGroups, totals: Object.assign(Array(257), { 0: 17 }) } },
    { publicGroups: { ...evidence.publicGroups, totals: [0, ...evidence.publicGroups.totals.slice(1)] } },
    { publicGroups: { ...evidence.publicGroups, submits: 257 } },
    { lifetime: { ...evidence.lifetime, rejected: false } },
    { lifetime: { ...evidence.lifetime, unmaps: 0 } } ]) {
    assert.throws(() => assertGpuEvidence({ ...evidence, ...patch }));
  }
});
