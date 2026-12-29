import type { Entity, Input, Scene } from "./scenes";
import { createWorld, readFrameDirty, strategies, type Frame, type Strategy } from "./world";
export interface Difference { tick: number; id: number; field: string; expected: unknown; actual: unknown }
const fields: readonly (keyof Entity)[] = ["id","x","y","kind","active","angle","generation","vx","vy","ttl","count","energy","rotating","speed","stateMode"];
export function firstDifference(expected: Frame, actual: Frame): Difference | undefined {
 if(expected.tick!==actual.tick) return {tick:expected.tick,id:-1,field:"tick",expected:expected.tick,actual:actual.tick};
 if(expected.rows.length!==actual.rows.length) return {tick:expected.tick,id:-1,field:"length",expected:expected.rows.length,actual:actual.rows.length};
 for(let i=0;i<expected.rows.length;i++) for(const field of fields) {
  const a=expected.rows[i][field], b=actual.rows[i][field];
  if(!Object.is(a,b)) return {tick:expected.tick,id:expected.rows[i].id,field,expected:a,actual:b};
 }
}
export async function compareCheckpoint(scene: Scene, load: number, frame: Frame, inputs: readonly Input[]) {
 if(inputs.length!==5) throw new RangeError("Exactly five inputs are required");
 const worlds: ReturnType<typeof createWorld>[]=[];
 const summaries: {strategy:Strategy;ticks:number;averageMs:number;dirty:ReturnType<typeof readFrameDirty>}[]=[];
 let difference: (Difference & {strategy:Strategy}) | undefined;
 try {
  for(const strategy of strategies) {worlds.push(createWorld(scene,load,strategy,frame)); summaries.push({strategy,ticks:0,averageMs:0,dirty:undefined});}
  for(const input of inputs) {
   let expected: Frame | undefined;
   for(let i=0;i<worlds.length;i++) {
    const started=performance.now(); const actual=await worlds[i].tick(input);
    summaries[i].averageMs+=(performance.now()-started)/5; summaries[i].ticks++;
    summaries[i].dirty=readFrameDirty(actual);
    if(expected && !difference) {const delta=firstDifference(expected,actual); if(delta) difference={...delta,strategy:strategies[i]};}
    expected ??= actual;
   }
  }
  return {difference,strategies:summaries};
 } finally {for(const world of worlds) world.dispose();}
}
