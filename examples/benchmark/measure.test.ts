// @vitest-environment jsdom
import {expect, it} from "vitest";
import {libraries,measure} from "./measure";

for(let id=8;id<=20;id++) it("validates scenario "+id,async()=>{
  for(const v of ["A","B","C"] as const) for(const library of libraries) {
    const result=await measure(id,v,library,{scale:1,seconds:0,frames:2,signal:new AbortController().signal});
    expect(result.valid,JSON.stringify(result)).toBe(true);
    expect(result.chunkMs.length).toBeGreaterThan(0);
    expect(document.body.childElementCount).toBe(0);
  }
},15000);
