import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import { createServer } from "vite";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "msedge"});
const results = {};
try {
  for (const lang of ["ko","en"]) {
    const server = await createServer({
      configFile:fileURLToPath(new URL("../"+lang+"/demo/vite.config.ts",import.meta.url)),
      server:{host:"127.0.0.1",port:0,hmr:false}
    });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    try {
      await server.listen();
      await page.goto(server.resolvedUrls.local[0]);
      await page.waitForSelector("#case option",{state:"attached"});
      const ids = await page.locator("#case option").evaluateAll(list => list.map(o=>o.value).filter(Boolean));
      assert.ok(ids.length && new Set(ids).size === ids.length);
      const rows = results[lang] = {};
      for (const id of ids) {
        console.log(lang,id);
        await page.evaluate(id => {location.hash=id;},id);
        await page.waitForFunction(id=>document.querySelector("#case").value===id &&
          !!document.querySelector("[data-case]"),id,{timeout:5000});
        const snapshot = () => page.evaluate(() => ({
          purpose:document.querySelector("[data-guide-purpose]")?.innerText,
          steps:document.querySelectorAll("[data-guide] ol li").length,
          children:document.querySelector("[data-case]").childElementCount
        }));
        rows[id] = await snapshot();
        assert.ok(rows[id].purpose && rows[id].steps && rows[id].children,lang+"/"+id);
        const screen = page.locator("[data-case]");
        const press = name => screen.getByRole("button",{name,exact:true}).click({timeout:5000});
        if (id==="selection-lab") {
          assert.equal(await screen.locator("[data-lab]").count(),0);
          await screen.locator('[data-example="letters"]').click();
          await press("ABC");
          await press("BCD");
          await screen.locator('[data-original="letters"] text').filter({hasText:/^A$/}).waitFor({state:"detached"});
          await screen.locator('[data-original="letters"] text').filter({hasText:/^D$/}).waitFor();
        }
        if (id==="selection-observatory") {
          const step = await screen.locator("[data-lab]").getAttribute("data-lab");
          await screen.locator("[data-next]").click();
          assert.notEqual(await screen.locator("[data-lab]").getAttribute("data-lab"),step);
        }
        if (id==="ecs") {
          await press(lang==="ko"?"한 틱 실행":"Step");
          await screen.locator("[data-ecs-tick]").filter({hasText:/^1$/}).waitFor({timeout:5000});
          await press(lang==="ko"?"체크포인트 저장":"Save checkpoint");
          await press(lang==="ko"?"5틱 네 전략 비교":"Compare four strategies for 5 ticks");
          assert.match(await screen.locator("[data-ecs-comparison]").innerText({timeout:10000}),/5틱 상태 일치|States match at all 5 ticks/);
        }
        if (id==="ecs-verification") {
          await screen.locator("input").first().fill("1");
          await press(lang==="ko"?"대조 실행":"Run comparison");
          assert.equal(await screen.locator("[data-verdict]").innerText({timeout:10000}),lang==="ko"?"일치":"Match");
        }
        await page.locator("#restart").click();
        assert.deepEqual(await snapshot(),rows[id],lang+"/"+id);
        assert.deepEqual(errors,[],lang+"/"+id+" "+errors.join(", "));
      }
      console.log(lang,ids.length);
    } finally { await page.close(); await server.close(); }
  }
  assert.deepEqual(Object.keys(results.ko).sort(),Object.keys(results.en).sort());
  if (process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(results,null,2),{flag:"wx"});
} finally { await browser.close(); }
