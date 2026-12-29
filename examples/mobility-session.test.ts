import { expect, it } from "vitest";
import { analyze, type Request, type Response } from "./mobility-analytics";
import { allocate } from "./mobility-data";
import { ALL, WORDS, type Kernel } from "./mobility-types";
import { createSessionFactory, createWorkerSession } from "./mobility-session";

class Device implements Kernel {
  label = "device";
  disposed = 0;
  calls = 0;
  fail = false;
  counters = { writes: 0, submissions: 0, reads: 0, copyMs: 0, computeMs: 0 };
  run(): Uint32Array | Promise<Uint32Array> {
    if (this.fail) throw Error("device lost");
    this.calls++;
    this.counters.reads++;
    return new Uint32Array(WORDS);
  }
  runBatch = async () => new Float64Array(await this.run());
  dispose() { this.disposed++; }
}
const job = (id: number, op: Request["op"] = "query"): Request =>
  ({ id, op, query: ALL, size: 100_000, backend: "webgpu", repeats: 1 });

it("keeps one device for ten analyses and preserves prototype, spread counters and batch execution", async () => {
  const devices: Device[] = [];
  const session = createSessionFactory(() => { const d = new Device(); devices.push(d); return d; });
  for (let i = 0; i < 10; i++) await analyze(allocate(1), ALL, "webgpu", session.create);
  expect(devices).toHaveLength(1);
  expect(devices[0].disposed).toBe(0);
  const kernel = await session.create("webgpu") as Device;
  expect(kernel).toBeInstanceOf(Device);
  expect(({ ...kernel }).label).toBe("device");
  await ({ ...kernel }).runBatch();
  expect(({ ...kernel }).counters.reads).toBe(11);
  session.release(); session.release();
  expect(devices[0].disposed).toBe(1);
});

it.each(["run", "runBatch"] as const)("evicts a device after an actual %s error", async method => {
  const device = new Device();
  const session = createSessionFactory(() => device);
  const kernel = await session.create("webgpu") as Device;
  device.fail = true;
  await expect((async () => { await kernel[method](); })()).rejects.toThrow("device lost");
  session.release();
  expect(device.disposed).toBe(1);
});

it("releases a device whose creation finishes after reset", async () => {
  let finish!: (kernel: Kernel) => void;
  const session = createSessionFactory(() => new Promise(resolve => { finish = resolve; }));
  const pending = session.create("webgpu");
  session.release();
  const device = new Device(); finish(device);
  await expect(pending).rejects.toThrow(/cancel/i);
  expect(device.disposed).toBe(1);
});

it.each([false, true])("suppresses stale success/error and runs only the latest queued query (error=%s)", async failure => {
  const messages: Response[] = [];
  let pause = false;
  let finish!: () => void;
  let started!: () => void;
  const active = new Promise<void>(resolve => { started = resolve; });
  class DelayedDevice extends Device {
    override run() {
      if (!pause) return super.run();
      return new Promise<Uint32Array>((resolve, reject) => {
        finish = () => failure ? reject(Error("old error")) : resolve(new Uint32Array(WORDS));
        started();
      });
    }
  }
  const session = createWorkerSession(() => new DelayedDevice(), message => messages.push(message));
  await session.receive(job(1, "prepare"));
  messages.length = 0;
  pause = true;
  const old = session.receive(job(2));
  await active;
  session.receive(job(3));
  session.receive(job(4));
  pause = false;
  finish(); await old;
  expect(messages.map(m => [m.id, m.type])).toEqual([[4, "result"]]);
  session.reset();
});

it("recreates after failure and releases when switching backends without inventing runBatch", async () => {
  const devices: Device[] = [];
  const session = createSessionFactory(() => {
    const d = new Device(); devices.push(d);
    return { run: d.run.bind(d), dispose: d.dispose.bind(d) };
  });
  const first = await session.create("webgpu");
  expect("runBatch" in first).toBe(false);
  devices[0].fail = true;
  await expect(first.run(allocate(1), 0, 1, ALL)).rejects.toThrow("device lost");
  await session.create("webgpu");
  await session.create("wasm");
  expect(devices.map(d => d.disposed)).toEqual([1, 1, 0]);
  session.release();
});

it("invalidates pending creation and emits nothing after reset", async () => {
  let finish!: (kernel: Kernel) => void;
  const messages: Response[] = [];
  const session = createWorkerSession(() => new Promise(resolve => { finish = resolve; }), m => messages.push(m));
  const pending = session.receive(job(1, "prepare"));
  while (!finish) await new Promise(resolve => setTimeout(resolve, 0));
  session.reset();
  const device = new Device(); finish(device);
  await pending;
  expect(messages.filter(m => m.type !== "progress")).toEqual([]);
  expect(device.disposed).toBe(1);
});

it("releases normal sessions before comparison and data replacement", async () => {
  const devices: Device[] = [];
  const session = createWorkerSession(() => { const d = new Device(); devices.push(d); return d; }, () => {});
  await session.receive(job(1, "prepare"));
  await session.receive(job(2, "compare"));
  expect(devices).toHaveLength(4);
  expect(devices.map(d => d.disposed)).toEqual([1, 1, 1, 1]);
  await session.receive(job(3));
  await session.receive(job(4, "prepare"));
  expect(devices[4].disposed).toBe(1);
  session.reset();
  expect(devices[5].disposed).toBe(1);
});
