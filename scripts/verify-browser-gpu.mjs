import { pathToFileURL } from 'node:url';
import { isMainModulePath } from './run-vitest.mjs';

export function assertGpuEvidence(result) {
  const adapter = Object.values(result.adapter ?? {}).join(' ');
  if (!adapter.trim() || /swiftshader|llvmpipe|software|lavapipe|microsoft basic/i.test(adapter)) {
    throw Error('Hardware adapter evidence required: ' + adapter);
  }
  if (!(result.submits >= 12)) throw Error('Missing GPU submissions');
  const expected = [0.5, 31.5, 32, 32.5, 128, 4, 17, 14, 16, 1];
  if (result.totals?.length !== expected.length || expected.some((value, i) => result.totals[i] !== value)) {
    throw Error('GPU boundary/lane totals mismatch: ' + JSON.stringify(result.totals));
  }
  if (result.aggregate?.backend !== 'webgpu' || result.aggregate.total !== 32768.5) {
    throw Error('Forced public aggregate did not execute correctly on WebGPU');
  }
  if (result.aggregate.submits !== 2 || result.aggregate.uploads !== 2 || result.aggregate.maps !== 2 || result.aggregate.uploadBytes !== 263168) {
    throw Error('GPU batching evidence mismatch');
  }
  const groups = result.publicGroups;
  if (groups?.backend !== 'webgpu' || groups.totals?.length !== 257 || groups.totals[0] !== 17)
    throw Error('Public GPU group totals mismatch');
  for (let i = 1; i < 257; i++) {
    if (groups.totals[i] !== i) throw Error('Public GPU group totals mismatch');
  }
  if (groups.submits !== 2 || groups.maps !== 2) throw Error('Public GPU small group batching mismatch');
  const valid = value => Number.isFinite(value) && value >= 0;
  if (result.timings?.length !== 3) throw Error('Missing timing modes');
  for (const [index, mode] of [false,true,'timestamp'].entries()) {
    const observed = result.timings[index];
    const stage = observed.stages;
    const timestamp = mode === 'timestamp' && stage?.gpuMs !== null;
    if (mode !== observed.mode || !valid(observed.milliseconds) || observed.submits !== 2 ||
        observed.uploads !== 2 || observed.uploadBytes !== 257*256*4 || observed.maps !== (timestamp ? 4 : 2)) {
      throw Error('Timing mode or transfer mismatch');
    }
    if (!mode && stage !== null) throw Error('Unexpected instrumentation');
    if (mode && (!stage || !['writeMs','encodeMs','submitMs','mapMs','mergeMs'].every(k=>valid(stage[k])) ||
        (timestamp ? !valid(stage.gpuMs) : stage.gpuMs !== null) || stage.submissions !== observed.submits ||
        stage.uploads !== observed.uploads || stage.uploadBytes !== observed.uploadBytes ||
        stage.maps !== observed.maps || stage.readbackBytes !== 257*4 + (timestamp ? 32 : 0))) {
      throw Error('Invalid timing evidence');
    }
  }
  const lifetime = result.lifetime;
  if (!lifetime?.rejected || lifetime.devices !== 1 || lifetime.buffers !== 3 || lifetime.unmaps !== 1) {
    throw Error('Public GPU disposal cleanup mismatch');
  }
}

async function main() {
  // The dedicated runner provisions Playwright locally; no global APPDATA lookup.
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
  const { createServer } = await import('vite');
  const server = await createServer({ configFile: false, server: { host: '127.0.0.1', port: 0 },
    optimizeDeps: { noDiscovery: true, include: [] },
    define: { __BEHAVON_DEVELOPMENT__: 'false', __BEHAVON_INSPECTOR__: 'false',
      __BEHAVON_BUILD_INFO__: JSON.stringify({ mode: 'prod', version: 'gpu-source-probe' }) } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ channel: process.env.GPU_BROWSER_CHANNEL || 'msedge', headless: true, timeout: 30000 });
    const page = await browser.newPage();
    await page.addInitScript(() => {
      globalThis.__BEHAVON_DEVELOPMENT__ = false;
      globalThis.__BEHAVON_INSPECTOR__ = false;
      globalThis.__BEHAVON_BUILD_INFO__ = { mode: 'prod', version: 'gpu-source-probe' };
    });
    const errors = [];
    page.on('console', message => { if (message.type() === 'error' || message.text().startsWith('GPU probe:')) console.error('Browser:', message.text()); });
    page.on('pageerror', error => errors.push(String(error)));
    await page.route('**/gpu-probe', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>WebGPU source probe</title>' }));
    await page.goto(`${server.resolvedUrls.local[0]}gpu-probe`);
    const result = await page.evaluate(async () => {
      const timeout = new Promise((_, reject) => setTimeout(() => reject(Error('GPU probe timed out after 45s')), 45000));
      return Promise.race([(async () => {
        console.info('GPU probe: loading source');
        const { runGpuProbe } = await import('/scripts/browser-gpu-probe.mjs');
        console.info('GPU probe: running source');
        return runGpuProbe();
      })(), timeout]);
    });
    console.log(JSON.stringify({ browser: browser.version(), source: 'src/index.ts + src/internal/dimension-gpu.ts (Vite, no dist)', ...result, errors }, null, 2));
    if (errors.length) throw Error(errors.join('\n'));
    assertGpuEvidence(result);
    if (process.argv.includes('--negative-controls')) {
      for (const control of ['omit', 'duplicate', 'public-omit', 'public-duplicate']) {
        const negative = await page.evaluate(async control => {
          const { runGpuProbe } = await import('/scripts/browser-gpu-probe.mjs');
          return runGpuProbe(control);
        }, control);
        let detected = false;
        try { assertGpuEvidence(negative); }
        catch (error) { detected = /totals mismatch|Forced public aggregate did not execute correctly/.test(error.message); }
        if (!detected) throw Error('Lane negative control was not detected: ' + control);
        console.log(JSON.stringify({ negativeControl: control, lateLaneTotals: negative.totals.slice(6), detected }));
      }
    }
  } finally { await browser?.close(); await server.close(); }
}

if (isMainModulePath(process.argv[1], import.meta.url)) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
