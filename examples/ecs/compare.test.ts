import { expect, it } from "vitest";
import { compareCheckpoint, firstDifference } from "./compare";
import { taskResult } from "./tasks";
import { createWorld, strategies } from "./world";
import * as worldModule from "./world";
import { vi } from "vitest";
import { scenes, type Input, type Scene } from "./scenes";
it("compares five ticks without advancing the checkpoint", async () => {
 const w = createWorld("state", 3, "plain");
 try { const r = await compareCheckpoint("state", 3, w.read(), [{action:"toggle",center:0,radius:1},{},{},{},{}]); expect(r.difference).toBeUndefined(); expect(r.strategies.map(s=>s.ticks)).toEqual([5,5,5,5]); expect(r.strategies[0].dirty).toBeUndefined(); expect(w.read().tick).toBe(0); } finally { w.dispose(); }
});
it("retains a tick-two divergence that disappears before tick five and disposes every world", async () => {
 const original = worldModule.createWorld;
 const disposed: string[] = [];
 vi.spyOn(worldModule, "createWorld").mockImplementation((scene, load, strategy, initial) => {
  const world = original(scene, load, strategy, initial);
  return {...world, async tick(input) {
   const frame = await world.tick(input);
   return strategy === "array" && frame.tick === 2 ? {tick: frame.tick, rows: [{...frame.rows[0], x: 99}, ...frame.rows.slice(1)]} : frame;
  }, dispose() { disposed.push(strategy); world.dispose(); }};
 });
 const source = original("state",3,"plain");
 try {
  const result=await compareCheckpoint("state",3,source.read(),[{},{},{},{},{}]);
  expect(result.difference).toEqual({strategy:"array",tick:2,id:0,field:"x",expected:0,actual:99});
  expect(disposed).toEqual(["plain","array","batch","ecs"]);
 } finally { source.dispose(); }
});

it.each(strategies)("observes all eight tasks using real %s scene transitions", async strategy => {
 const scripts: Record<Scene, readonly Input[]> = {
  state:[{action:"toggle",center:0,radius:1}], kick:[{action:"kick"},{}],
  boids:[{}],traffic:[{action:"signal"},{}],factory:[{action:"bottleneck"},{action:"bottleneck"},{action:"bottleneck"},{action:"bottleneck"},{action:"bottleneck"},{action:"bottleneck"},{},{}],
  particles:[{action:"burst"},{},{},{}],life:[{},{}],crowd:Array.from({length:15},()=>({})),
 };
 for(const scene of scenes) {
  const w=createWorld(scene,scene==="life"?36:4,strategy),start=w.read();
  try { expect(taskResult(scene,start,start).passed,scene).toBe(false); for(const input of scripts[scene]) await w.tick(input); expect(taskResult(scene,start,w.read()).passed,scene).toBe(true); }
  finally {w.dispose();}
 }
});
it.each(scenes)("replays the same %s checkpoint twice, including expired slot reuse", async scene => {
 const world=createWorld(scene,36,"plain");
 try {
  const initial=world.read();
  const inputs: Input[]=scene==="particles" ? [{action:"burst"},{},{},{},{action:"burst"}]
   : scene==="state" ? [{action:"toggle",center:0,radius:1},{},{action:"toggle",center:0,radius:1},{},{}]
   : [{},{},{},{},{}];
  expect((await compareCheckpoint(scene,36,initial,inputs)).difference).toBeUndefined();
  expect((await compareCheckpoint(scene,36,initial,inputs)).difference).toBeUndefined();
  expect(world.read()).toBe(initial);
 } finally {world.dispose();}
});

it("keeps the hand-calculated state coordinates and angles", async () => {
 const world=createWorld("state",3,"ecs");
 try {
  const one=await world.tick({action:"toggle",center:0,radius:1});
  expect(one.rows.map(r=>[r.x,r.y,r.active,r.angle])).toEqual([[0,0,true,1],[1,0,true,1],[3,0,false,0]]);
  const two=await world.tick();
  expect(two.rows.map(r=>r.angle)).toEqual([2,2,0]);
 } finally {world.dispose();}
});
it("identifies the first field at the divergent tick", () => {
 const a = {tick:2,rows:[{id:7,x:1,y:0,kind:"stationary",angle:2}]};
 expect(firstDifference(a,{tick:2,rows:[{...a.rows[0],x:9}]})).toEqual({tick:2,id:7,field:"x",expected:1,actual:9});
 expect(firstDifference(a,a)).toBeUndefined();
});
it("disposes every comparison world when a tick rejects", async () => {
 const original = worldModule.createWorld;
 const disposed: string[] = [];
 vi.spyOn(worldModule, "createWorld").mockImplementation((scene, load, strategy, initial) => {
  const world = original(scene, load, strategy, initial);
  return {...world, tick: strategy === "batch" ? async () => {throw new Error("interrupted");} : world.tick,
   dispose() {disposed.push(strategy);world.dispose();}};
 });
 const source=original("state",3,"plain");
 try {
  await expect(compareCheckpoint("state",3,source.read(),[{},{},{},{},{}])).rejects.toThrow("interrupted");
  expect(disposed).toEqual(["plain","array","batch","ecs"]);
 } finally {source.dispose();}
});
it("distinguishes factory recovery from continuous blocking", async () => {
 for(const blocked of [false,true]) { const w=createWorld("factory",4,"plain"); const start=w.read(); try {for(let t=1;t<=8;t++) await w.tick(t<=6||blocked?{action:"bottleneck"}:{}); expect(taskResult("factory",start,w.read()).passed).toBe(!blocked);} finally{w.dispose();} }
});

it.each(strategies)("reports hand-calculated factory recovery metrics for %s", async strategy => {
 const world = createWorld("factory", 4, strategy);
 const start = world.read();
 try {
  for (let tick = 1; tick <= 6; tick++) await world.tick({action:"bottleneck"});
  expect(taskResult("factory", start, world.read())).toEqual({ticks:6, passed:false, throughput:0, waiting:2, idle:0, unprocessed:6});
  await world.tick();
  await world.tick();
  expect(taskResult("factory", start, world.read())).toEqual({ticks:8, passed:true, throughput:0.25, waiting:0, idle:1, unprocessed:6});
 } finally {world.dispose();}
});
