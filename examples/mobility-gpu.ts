import { BLOCK, WORDS } from "./mobility-types";
import type { Kernel, Columns } from "./mobility-types";

const GROUP = 256;
const CAPACITY = BLOCK * 3;
const RESULT_BYTES = WORDS * 8;
const shader = /* wgsl */ `
struct Params { n: u32, zone: i32, start: u32, end: u32,
  period: i32, minimum: u32, maximum: u32, groups: u32, base: u32 }
@group(0) @binding(0) var<storage, read> hours: array<u32>;
@group(0) @binding(1) var<storage, read> origins: array<u32>;
@group(0) @binding(2) var<storage, read> destinations: array<u32>;
@group(0) @binding(3) var<storage, read> fares: array<u32>;
@group(0) @binding(4) var<storage, read> minutesCol: array<u32>;
@group(0) @binding(5) var<storage, read> metersCol: array<u32>;
@group(0) @binding(6) var<uniform> q: Params;
@group(0) @binding(7) var<storage, read_write> partial: array<u32>;
@group(0) @binding(8) var<storage, read_write> result: array<vec2<u32>>;
override banks: u32 = 1u;
var<workgroup> local: array<atomic<u32>, 1832>;
@compute @workgroup_size(256)
fn selectTrips(@builtin(local_invocation_index) lane: u32,
               @builtin(workgroup_id) group: vec3<u32>) {
  for (var s = lane; s < 458u * banks; s += 256u) {
    atomicStore(&local[s], select(0u, 0xffffffffu, s % 458u == 4u));
  }
  workgroupBarrier();
  let b = (lane % banks) * 458u;
  for (var j = group.x*1024u+lane; j < min(q.n,(group.x+1u)*1024u); j += 256u) {
    let i = j + q.base;
    let hour = hours[i]; let origin = origins[i]; let meters = metersCol[i];
    let period = hour / 672u; let time = hour % 24u;
    if ((q.zone < 0 || origin == u32(q.zone)) && time >= q.start && time < q.end &&
        (q.period < 0 || period == u32(q.period)) && meters >= q.minimum && meters <= q.maximum) {
      let fare = fares[i];
      atomicAdd(&local[b], 1u); atomicAdd(&local[b+1u], fare);
      atomicAdd(&local[b+2u], minutesCol[i]); atomicAdd(&local[b+3u], meters);
      atomicMin(&local[b+4u], fare); atomicMax(&local[b+5u], fare);
      atomicAdd(&local[b+6u+origin], 1u); atomicAdd(&local[b+22u+hour%168u], 1u);
      atomicAdd(&local[b+190u+origin*16u+destinations[i]], 1u);
      atomicAdd(&local[b+446u+fare/1000u], 1u); atomicAdd(&local[b+456u+period], 1u);
    }
  }
  workgroupBarrier();
  for (var s = lane; s < 458u; s += 256u) {
    var value = atomicLoad(&local[s]);
    for (var k = 1u; k < banks; k++) {
      let v = atomicLoad(&local[k*458u+s]);
      if (s == 4u) { value = min(value,v); }
      else if (s == 5u) { value = max(value,v); }
      else { value += v; }
    }
    partial[group.x*458u+s] = value;
  }
}
@compute @workgroup_size(256)
fn reduce(@builtin(global_invocation_id) id: vec3<u32>) {
  let s = id.x;
  if (s >= 458u) { return; }
  var lo = select(0u,0xffffffffu,s == 4u);
  var hi = 0u;
  for (var g = 0u; g < q.groups; g++) {
    let v = partial[g*458u+s];
    if (s == 4u) { lo = min(lo,v); }
    else if (s == 5u) { lo = max(lo,v); }
    else { lo += v; hi += select(0u,1u,lo < v); }
  }
  result[s] = vec2<u32>(lo,hi);
}`;

// Minimal structural WebGPU boundary keeps this example independent of optional
// ambient WebGPU typings. Numeric flags are the WebGPU API's stable bit values.
type Gpu = { requestAdapter(): Promise<{ features?: Set<string>; requestDevice(options: unknown): Promise<Device> } | null> };
type Buffer = { destroy(): void; mapAsync(mode: number): Promise<void>; getMappedRange(): ArrayBuffer; unmap(): void };
type Pipeline = { getBindGroupLayout(index: number): unknown };
type Pass = { setPipeline(p: Pipeline): void; setBindGroup(i: number, b: unknown): void; dispatchWorkgroups(n: number): void; end(): void };
type Device = {
  limits: Record<string, number>; lost: Promise<{ message: string }>;
  queue: { writeBuffer(b: Buffer, offset: number, data: ArrayBufferView): void; submit(commands: unknown[]): void };
  pushErrorScope?(type: "out-of-memory"): void;
  popErrorScope?(): Promise<unknown>;
  createQuerySet(options: unknown): {destroy():void};
  createBuffer(d: { size: number; usage: number }): Buffer;
  createShaderModule(d: { code: string }): unknown;
  createComputePipelineAsync(d: { layout: string; compute: { module: unknown; entryPoint: string; constants: Record<string,number> } }): Promise<Pipeline>;
  createBindGroup(d: { layout: unknown; entries: { binding: number; resource: { buffer: Buffer } }[] }): unknown;
  createCommandEncoder(): { beginComputePass(options: unknown): Pass; resolveQuerySet(q:unknown,a:number,b:number,c:Buffer,d:number):void; copyBufferToBuffer(a: Buffer, ao: number, b: Buffer, bo: number, n: number): void; finish(): unknown };
  destroy(): void;
};

/** Each slot owns six fixed column buffers and its own reduction and mapping state.
 * No array of pending work grows with the row count. */
export async function createGpu(banks: 1 | 4 = 1, measure: boolean | "off" = true): Promise<Kernel> {
  const gpu = (globalThis.navigator as unknown as { gpu?: Gpu } | undefined)?.gpu;
  const adapter = await gpu?.requestAdapter();
  if (!adapter) throw Error("WebGPU adapter unavailable");
  const enabled = measure !== "off";
  const timestamps = measure === true && !!adapter.features?.has("timestamp-query");
  const device = await adapter.requestDevice({requiredFeatures: timestamps ? ["timestamp-query"] : []});
  const resources = new Set<{ destroy(): void }>();
  const counters = { writes:0, submissions:0, reads:0, copyMs:0, computeMs:0,
      inputBytes:0, residentBytes:0, encodeMs:0, submitMs:0, mapMs:0, gpuMs:timestamps ? 0 : undefined };
  let resident: {data:Columns; buffers:Buffer[]; bindings:unknown[]} | undefined;
  let failure: Error | undefined;
  let rejectLost!: (error: Error) => void;
  const lost = new Promise<never>((_, reject) => { rejectLost = reject; });
  void lost.catch(() => {});
  function dispose() {
    if (failure) return;
    close(Error("WebGPU kernel disposed"));
  }
  function close(error: Error) {
    if (failure) return;
    failure = error;
    rejectLost(error);
    for (const item of resources) item.destroy();
    resources.clear();
    resident = undefined;
    if (enabled) counters.residentBytes = 0;
    device.destroy();
  }
  function buffer(size: number, usage: number) {
    const item = device.createBuffer({size, usage});
    resources.add(item);
    return item;
  }
  try {
    const partialBytes = CAPACITY / 1024 * WORDS * 4;
    const required = {
      maxBufferSize: CAPACITY*4, maxStorageBufferBindingSize: CAPACITY*4,
      maxComputeWorkgroupStorageSize: WORDS*16, maxComputeInvocationsPerWorkgroup: GROUP,
      maxComputeWorkgroupSizeX: GROUP, maxComputeWorkgroupsPerDimension: CAPACITY/1024,
      maxStorageBuffersPerShaderStage: 7, maxUniformBufferBindingSize: 48,
    };
    for (const [name, minimum] of Object.entries(required)) {
      if (!(device.limits[name] >= minimum)) throw Error("WebGPU limit " + name);
    }
    void device.lost.then(info => close(Error("WebGPU device lost: " + info.message)));
    const module = device.createShaderModule({code: shader});
    const pipeline = (entryPoint: string, constants: Record<string,number>) => Promise.race([
      device.createComputePipelineAsync({layout:"auto", compute:{module,entryPoint,constants}}),lost]);
    const filter = await pipeline("selectTrips", {banks});
    const reduce = await pipeline("reduce", {});
    const bind = (p: Pipeline, values: Buffer[], start: number) => device.createBindGroup({
      layout:p.getBindGroupLayout(0),
      entries:values.map((buffer,i)=>({binding:start+i,resource:{buffer}})),
    });
    const readBytes = RESULT_BYTES + (timestamps ? 16 : 0);
    function makeSlot() {
      const input = Array.from({length:6},()=>buffer(CAPACITY*4,136));
      const uniform = buffer(48,72), partial = buffer(partialBytes,128);
      const output = buffer(RESULT_BYTES,132), readback = buffer(readBytes,9);
      const querySet = timestamps ? device.createQuerySet({type:"timestamp",count:2}) : undefined;
      if (querySet) resources.add(querySet);
      const resolve = querySet ? buffer(16,516) : undefined;
      return {busy:false, input, uniform, output, readback, querySet, resolve, partial,
        filter:bind(filter,[...input,uniform,partial],0),reduce:bind(reduce,[uniform,partial,output],6)};
    }
    const slots = [makeSlot(),makeSlot()];
    // The Worker publishes immutable columns. Every prepare operation creates
    // a new object, even when the selected size stays unchanged.
    let preparing = false;
    async function prepare(data: Columns) {
      if (failure) throw failure;
      if (preparing || slots.some(slot=>slot.busy)) throw Error("WebGPU kernel already running");
      if (resident?.data === data) return;
      if (resident) {
        for (const item of resident.buffers) { item.destroy(); resources.delete(item); }
        resident = undefined;
      }
      if (enabled) counters.residentBytes = 0;
      const size = data.hour.length;
      const bytes = size*4;
      if (!size || size > 10_000_000 || bytes > Math.min(device.limits.maxBufferSize,device.limits.maxStorageBufferBindingSize)) return;
      const columns = [data.hour,data.origin,data.destination,data.fare,data.minutes,data.meters];
      if (columns.some(c=>c.length!==size)) throw RangeError("Unequal trip column lengths");
      preparing = true;
      const allocated: Buffer[] = [];
      try {
        device.pushErrorScope?.("out-of-memory");
        let oom;
        try {
          for (let i=0;i<6;i++) allocated.push(buffer(bytes,136));
        } finally {
          if (device.popErrorScope) oom = await Promise.race([device.popErrorScope(),lost]);
        }
        if (failure) throw failure;
        if (oom) {
          for (const item of allocated) { item.destroy(); resources.delete(item); }
          return;
        }
        const start = enabled ? performance.now() : 0;
        for (let first=0;first<size;first+=BLOCK) {
          const end = Math.min(first+BLOCK,size);
          columns.forEach((column,i)=>device.queue.writeBuffer(allocated[i],first*4,column.subarray(first,end)));
          if (enabled) counters.writes += 6;
        }
        if (enabled) counters.copyMs += performance.now()-start;
        if (enabled) counters.inputBytes += size*24;
        if (enabled) counters.residentBytes = size*24;
        resident = {data,buffers:allocated,bindings:slots.map(s=>bind(filter,[...allocated,s.uniform,s.partial],0))};
      } catch (error) { dispose(); throw error; }
      finally { preparing = false; }
    }
    const runBatch: NonNullable<Kernel["runBatch"]> = async (data,offset,length,q) => {
      if (failure) throw failure;
      const slot = slots.find(s => !s.busy);
      if (!slot || preparing) throw Error("WebGPU kernel already running");
      if (!Number.isInteger(offset) || offset<0 || !Number.isInteger(length) || length<0 || length>CAPACITY) throw RangeError("Invalid GPU batch range");
      const columns = [data.hour,data.origin,data.destination,data.fare,data.minutes,data.meters];
      if (columns.some(c => offset+length > c.length)) throw RangeError("GPU batch exceeds columns");
      slot.busy = true;
      let mapped = false;
      try {
        const start = enabled ? performance.now() : 0;
        const groups = Math.ceil(length/1024);
        const saved = resident?.data === data ? resident : undefined;
        // Retain the 65,536-row transfer bound while submitting up to three blocks together.
        for (let start = 0; !saved && start < length; start += BLOCK) {
          const end = offset + Math.min(start + BLOCK, length);
          columns.forEach((c,i)=>device.queue.writeBuffer(slot.input[i],start*4,c.subarray(offset+start,end)));
          if (enabled) counters.writes += 6;
        }
        if (enabled) counters.writes++;
        if (enabled && !saved) counters.inputBytes += length*24;
        device.queue.writeBuffer(slot.uniform,0,new Uint32Array([length,q.zone,q.from,q.to,q.period,q.minMeters,q.maxMeters,groups,saved ? offset : 0]));
        const encoded = enabled ? performance.now() : 0;
        if (enabled) counters.copyMs += encoded-start;
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass(slot.querySet ? {timestampWrites:{
          querySet:slot.querySet,beginningOfPassWriteIndex:0,endOfPassWriteIndex:1}} : {});
        if (groups) { pass.setPipeline(filter); pass.setBindGroup(0,saved ? saved.bindings[slots.indexOf(slot)] : slot.filter); pass.dispatchWorkgroups(groups); }
        pass.setPipeline(reduce); pass.setBindGroup(0,slot.reduce); pass.dispatchWorkgroups(2); pass.end();
        encoder.copyBufferToBuffer(slot.output,0,slot.readback,0,RESULT_BYTES);
        if (slot.querySet && slot.resolve) {
          encoder.resolveQuerySet(slot.querySet,0,2,slot.resolve,0);
          encoder.copyBufferToBuffer(slot.resolve,0,slot.readback,RESULT_BYTES,16);
        }
        const commands = encoder.finish();
        const submitStart = enabled ? performance.now() : 0;
        device.queue.submit([commands]);
        if (enabled) counters.submissions++;
        const submitted = enabled ? performance.now() : 0;
        if (enabled) counters.encodeMs += submitStart-encoded;
        if (enabled) counters.submitMs += submitted-submitStart;
        await Promise.race([slot.readback.mapAsync(1),lost]);
        mapped = true;
        if (failure) throw failure;
        const end = enabled ? performance.now() : 0;
        if (enabled) counters.mapMs += end-submitted;
        if (enabled) counters.computeMs += end-encoded;
        if (enabled) counters.reads++;
        const bytes = slot.readback.getMappedRange();
        if (counters.gpuMs !== undefined) {
          const times = new BigUint64Array(bytes,RESULT_BYTES,2);
          if (times[1] < times[0]) counters.gpuMs = undefined;
          else counters.gpuMs += Number(times[1]-times[0])/1e6;
        }
        const words = new Uint32Array(bytes);
        const result = new Float64Array(WORDS);
        for (let j=0;j<WORDS;j++) result[j] = words[2*j]+words[2*j+1]*4294967296;
        return result;
      } catch (e) { dispose(); throw e; }
      finally { if (mapped && !failure) slot.readback.unmap(); slot.busy = false; }
    };
    let busy = false;
    return { counters: enabled ? counters : undefined, dispose, prepare, runBatch,
      async run(data,offset,length,q) {
        if (busy) throw Error("WebGPU kernel already running");
        if (length>BLOCK) throw RangeError("Invalid GPU block range");
        busy = true;
        try { return new Uint32Array(await runBatch(data,offset,length,q)); }
        finally { busy = false; }
      },
    };
  } catch (e) { dispose(); throw e; }
}
