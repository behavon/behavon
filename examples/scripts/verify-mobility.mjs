import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
let server, browser;
try {
  if (process.env.MOBILITY_SERVE === "1") {
    const {createServer} = await import("vite");
    server = await createServer({
      configFile:fileURLToPath(new URL("../ko/demo/vite.config.ts",import.meta.url)),
      server:{host:"127.0.0.1",port:0,hmr:false},
    });
    await server.listen();
  }
  const url = new URL(server?.resolvedUrls.local[0] || process.env.DEMO_URL || "http://127.0.0.1:5282/");
  assert(["localhost","127.0.0.1"].includes(url.hostname));
  url.hash = "analytics-benchmark";
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
  const page = await browser.newPage();
  // Development HMR updates would otherwise restart an in-flight measurement.
  await page.routeWebSocket(/127\.0\.0\.1|localhost/, () => {});
  const root = "/@fs/" + decodeURIComponent(new URL("../",import.meta.url).pathname).replace(/^\/([A-Z]:)/i,"$1");
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(240000);
  const results = { date: new Date().toISOString(), browser: browser.version(), runs: [] };
  for (const size of [100000,1000000,10000000]) {
    await page.goto(url.href);
    await page.reload();
    await page.locator(".trip-bar select").first().selectOption(String(size));
    if (!results.adapter) results.adapter = await page.evaluate(async () => {
      const a = await navigator.gpu?.requestAdapter();
      if (!a) throw Error("WebGPU unavailable");
      const {vendor,architecture,description,isFallbackAdapter} = a.info;
      return {vendor,architecture,description,isFallbackAdapter};
    });
    assert.equal(results.adapter.isFallbackAdapter, false);
    assert.doesNotMatch(JSON.stringify(results.adapter), /swiftshader|llvmpipe|software/i);
    if (!results.fixture) {

      results.fixture = await page.evaluate(async root => {
        const [{createJs},{createWasm},{createGpu},{ALL}] = await Promise.all(
          ["data","wasm","gpu","types"].map(name => import(root+"mobility-"+name+".ts")));
        const data = {hour:[8,8,8,9],origin:[0,0,1,0],destination:[1,2,2,1],
          fare:[1000,2000,900,500],minutes:[10,30,15,5],meters:[2000,4000,1000,500]};
        for (const key of Object.keys(data)) data[key] = new Uint32Array(data[key]);
        const observations = [];
        for (const create of [createJs,createWasm,createGpu]) {
          const kernel = await create();
          try {
            const a = await kernel.run(data,0,4,{...ALL,zone:0,from:8,to:9});
            const subset = [...a.slice(0,6),a[191],a[192]];
            const all = await kernel.run(data,0,4,ALL);
            observations.push([...subset,all[0],all[1]]);
          } finally { kernel.dispose(); }
        }
        return observations;
      },root);
      assert.deepEqual(results.fixture,Array(3).fill([2,3000,40,6000,1000,2000,1,1,4,4400]));
    }
    if (!results.controls) {
      results.controls = await page.evaluate(async root => {
        const load = name => import(root+"mobility-"+name+".ts");
        const [{createGpu},{ALL,BLOCK},{analyze,currentOnly}] = await Promise.all(["gpu","types","analytics"].map(load));
        const size=6*BLOCK+1;
        const col = n => new Uint32Array(size).fill(n);
        const data = {hour:col(8),origin:col(1),destination:col(15),fare:col(9999),minutes:col(120),meters:col(50000)};
        const gate = currentOnly(), old = gate.next(), fresh = gate.next();
        const order = [fresh,old].filter(id=>gate.accept(id));
        const k = await createGpu();
        try {
          const scan = runBatch => analyze(data,ALL,"webgpu",()=>({ ...k,runBatch,dispose(){} }));
          const actual = await scan(k.runBatch);
          const [included,excluded] = await Promise.all([
            k.runBatch(data,0,BLOCK+1,{...ALL,zone:1}),
            k.runBatch(data,size-1,1,{...ALL,zone:2})
          ]);
          const bad = await scan((d,i,n,q)=>k.runBatch(d,i,n === 1 ? 0 : n,q));
          return {mixedFilters:included[0]===BLOCK+1 && excluded[0]===0,wide:actual.stats[3]===size*50000,missingTail:bad.stats[0]===size-1 && actual.stats[0]===size,
            stale:order.length===1 && order[0]===fresh};
        } finally { k.dispose(); }
      },root);
      assert.deepEqual(results.controls,{mixedFilters:true,wide:true,missingTail:true,stale:true});
    }
    if (!results.variants) {
      results.variants = await page.evaluate(async root => {
        const load = name => import(root+"mobility-"+name+".ts");
        const [{createGpu},{ALL,BLOCK},{allocate,fill,createJs},{analyze}] =
          await Promise.all(["gpu","types","data","analytics"].map(load));
        const n = BLOCK*6 + 1;
        const data = allocate(n);
        for (let i=0;i<n;i+=BLOCK) fill(data,i,Math.min(BLOCK,n-i));
        const observations = [];
        for (const shape of ["generated","airport","one-origin","empty"]) {
          if (shape==="airport") data.destination.fill(15);
          if (shape==="one-origin") data.origin.fill(1);
          const q = shape==="empty" ? {...ALL,zone:2} : ALL;
          const expected = (await analyze(data,q,"js",createJs)).stats;
          for (const variant of ["serial","paired","split","no-timestamp","off"]) {
            const kernel = await createGpu(variant==="split"?4:1,variant==="off"?"off":variant!=="no-timestamp");
            try {
              const samples = [];
              for (let r=0;r<5;r++) {
                const result = await analyze(data,q,"webgpu",()=>({
                  ...kernel, serial:variant==="serial", dispose(){}
                }));
                if (result.stats.some((v,i)=>v!==expected[i])) throw Error("Variant mismatch "+shape+" "+variant);
                samples.push(result.elapsed);
              }
              if (variant==="off" ? kernel.counters!==undefined : kernel.counters.submissions!==15) throw Error("Unexpected variant submission count");
              observations.push({shape,variant,samples,counters:kernel.counters});
            } finally { kernel.dispose(); }
          }
        }
        return observations;
      },root);
    }
    const buttons = page.locator(".trip-bar button.primary");
    const count = expected => page.waitForFunction(n =>
      Number(document.querySelector(".trip-kpis strong")?.textContent.replaceAll(",","")) === n, expected);
    const cold = [];
    for (let i=0;i<5;i++) {
      const start = performance.now();
      await buttons.first().click();
      await count(size);
      cold.push(performance.now()-start);
    }
    const timing = await page.locator("[data-timing]").innerText();
    const compare = async repeats => {
      await page.locator(".trip-bar select").last().selectOption(String(repeats));
      await buttons.last().click();
      await page.locator("[data-comparison]").waitFor();
      const rows = await page.locator("[data-comparison] tbody tr").evaluateAll(list =>
        list.map(row => Array.from(row.cells,c => c.innerText.trim())));
      assert.deepEqual(rows.map(row=>row[1].split(" ")[0]),["reference","match","match"]);
      for (const row of rows) {
        assert.equal(row.at(-1).split("·").length,repeats);
        if (repeats === 34 && size >= 1_000_000) {
          const target = size === 1_000_000 ? 100 : 300;
          assert.match(row[1],parseFloat(row[5]) <= target ? /달성|p95 met/ : /미달|p95 missed/);
        }
      }
      return rows;
    };
    const startFrames = () => page.evaluate(() => {
      const frames = window.frameStats = { count:0, maxGap:0, start:performance.now(), last:performance.now() };
      function tick(now) {
        frames.count++;
        frames.maxGap = Math.max(frames.maxGap,now-frames.last);
        frames.last = now;
        frames.id = requestAnimationFrame(tick);
      }
      frames.id = requestAnimationFrame(tick);
    });
    const stopFrames = () => page.evaluate(() => {
      const f = window.frameStats;
      cancelAnimationFrame(f.id);
      return {fps:1000*f.count/(performance.now()-f.start), maxGap:f.maxGap};
    });
    await startFrames();
    console.log("Comparing",size);
    const rows = await compare(34);
    const frames = await stopFrames();
    const blocks = Math.ceil(size / 65536);
    const batches = Math.ceil(blocks / 3);
    assert.equal(rows[2][8], [6*blocks+batches*34,batches*34,batches*34].join(" / "));
    assert.equal(Number(rows[2][9]),size*24);
    assert.equal(rows[1][8], [6*blocks*34,0,0].join(" / "));
    await page.locator(".trip-bar button").filter({hasText:"07–10"}).click();
    await count(Math.floor(size/24)*3 + Math.max(0, Math.min(3,size%24-7)));
    const filtered = await compare(1);
    // The dashboard owns a different session from the comparison above.
    await page.locator(".trip-bar select").nth(1).selectOption("webgpu");
    await page.waitForFunction(mb => document.querySelector("[data-timing]")?.textContent.includes("GPU "+mb+" MB · ↑ "+mb+" MB"),size*24/1e6);
    const firstUpload = await page.locator("[data-timing]").innerText();
    await page.locator(".trip-bar button").filter({hasText:/초기화|Reset filters/}).click();
    await count(size);
    const reuse = await page.locator("[data-timing]").innerText();
    assert.ok(reuse.includes("GPU "+size*24/1e6+" MB · ↑ 0 MB"));
    // Read the dashboard's own two-frame timings after the reset query commits.
    const resetFrames = await page.locator(".trip-lab p")
      .filter({hasText:/최근 요청 → 두 번째 프레임|Last request → second frame/}).innerText();
    const [totalMs, afterResponseMs] = [...resetFrames.matchAll(/([\d.]+) ms/g)]
      .map(match => Number(match[1]));
    assert.ok(totalMs > 0 && afterResponseMs >= 0 && afterResponseMs <= totalMs, resetFrames);
    const zone = n => page.locator('[data-zone="'+n+'"]');
    await startFrames();
    for (const target of [5,1,5,1]) {
      const from = zone(target === 5 ? 1 : 5);
      await from.evaluate(button => button.scrollIntoView({block:"center",behavior:"instant"}));
      await from.hover();
      await page.mouse.down();
      const box = await zone(target).boundingBox();
      assert.ok(box && box.y >= 0 && box.y+box.height < page.viewportSize().height);
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2,{steps:16});
      await page.mouse.up();
      await page.waitForFunction(n => document.querySelector('[data-zone="'+n+'"]')?.ariaPressed === "true"
        && !document.querySelector(".trip-bar .primary").disabled,target,{timeout:5000});
    }
    const dragFrames = await stopFrames();
    results.runs.push({size,cold,timing,frames,dragFrames,rows,filtered,firstUpload,reuse,
      resetToSecondFrame: {totalMs, afterResponseMs}});
    console.log(size,rows.map(row=>[row[0],row[4],row[5]]));
  }
  assert.deepEqual(errors,[]);
  // Exercise the real module Worker error event and recover with an unmodified worker.
  await page.reload();
  const prepare = page.locator(".trip-bar button.primary").first();
  const sizes = page.locator(".trip-bar select").first();
  await sizes.selectOption("100000");
  await page.route(/mobility-worker\.ts(?:\?|$)/, route => route.fulfill({
    contentType:"application/javascript",body:'throw new Error("worker-fault-control")'
  }),{times:1});
  await prepare.click();
  const alert = page.locator(".trip-lab [role=alert]");
  await alert.waitFor({timeout:10000});
  assert.match(await alert.innerText(),/worker-fault-control/);
  assert.equal(await page.locator(".trip-kpis").count(),0);
  await prepare.click();
  await page.locator(".trip-kpis strong").first().waitFor({timeout:10000});
  assert.equal(await alert.count(),0);
  assert.equal(await page.locator(".trip-kpis strong").first().innerText(),"100,000");
  assert.ok(errors.every(message=>message.includes("worker-fault-control")));
  await page.evaluate(()=>Object.defineProperty(navigator,"deviceMemory",{value:2,configurable:true}));
  await sizes.selectOption("100000000");
  await prepare.click();
  await alert.waitFor({timeout:5000});
  assert.match(await alert.innerText(),/메모리가 부족|Insufficient memory/);
  assert.equal(await page.locator(".trip-kpis").count(),0);
  results.recovery = {workerFault:true,retryRows:100000,simulatedLowMemory:true};
  console.log(results.adapter);
  if (server) console.log(JSON.stringify(results));
  if (process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(results,null,2),{flag:"wx"});
} finally {
  try { await browser?.close(); } finally { await server?.close(); }
}
