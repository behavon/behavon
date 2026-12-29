import { analyze, compare, yieldTask, type Factory, type Request, type Response } from "./mobility-analytics";
import { allocate, fill } from "./mobility-data";
import { BLOCK, SIZES, type Columns, type Kernel } from "./mobility-types";

export function createSessionFactory(create: Factory) {
  let generation = 0;
  let current: { backend: Parameters<Factory>[0]; kernel: Kernel; view: Kernel } | undefined;
  function release() {
    generation++;
    const old = current;
    current = undefined;
    old?.kernel.dispose();
  }
  const factory: Factory = async backend => {
    if (current?.backend === backend) return current.view;
    release();
    const version = generation;
    const kernel = await create(backend);
    if (version !== generation) {
      kernel.dispose();
      throw Error("Cancelled");
    }
    // Preserve prototype extensions and expose borrowed methods to spread consumers.
    const view = Object.create(kernel, Object.getOwnPropertyDescriptors({ ...kernel })) as Kernel;
    const wrap = (method: (...args: never[]) => unknown) => async (...args: never[]) => {
      if (current?.kernel !== kernel) throw Error("Cancelled");
      try { return await method.apply(kernel, args); }
      catch (error) {
        if (current?.kernel === kernel) release();
        throw error;
      }
    };
    Object.defineProperties(view, {
      run: { enumerable: true, value: wrap(kernel.run as (...args: never[]) => unknown) },
      counters: { enumerable: true, get: () => kernel.counters },
      dispose: { enumerable: true, value: () => {} },
    });
    const batch = (kernel as Kernel & { runBatch?: (...args: never[]) => unknown }).runBatch;
    if (batch) Object.defineProperty(view, "runBatch", { enumerable: true, value: wrap(batch) });
    current = { backend, kernel, view };
    return view;
  };
  return { create: factory, release };
}

export function createWorkerSession(create: Factory, post: (message: Response) => void) {
  const session = createSessionFactory(create);
  let data: Columns | undefined;
  let prepareMs = 0;
  let generation = 0;
  let next: { request: Request; version: number } | undefined;
  let running = false;

  function reset() {
    generation++;
    next = undefined;
    data = undefined;
    prepareMs = 0;
    session.release();
  }
  async function execute({ id, op, query, size, backend, repeats }: Request, version: number) {
    const cancelled = () => version !== generation;
    const send = (message: Response) => { if (!cancelled()) post(message); };
    try {
      if (op === "prepare") {
        session.release();
        data = undefined;
        if (!SIZES.some(n => n === size)) throw Error("Unsupported size");
        const start = performance.now();
        const columns = allocate(size);
        let last = start;
        for (let i = 0; i < size; i += BLOCK) {
          fill(columns, i, Math.min(BLOCK, size - i));
          if (performance.now() - last >= 32) {
            send({ type: "progress", id, fraction: Math.min(1, (i + BLOCK) / size) });
            await yieldTask();
            if (cancelled()) return;
            last = performance.now();
          }
        }
        prepareMs = performance.now() - start;
        data = columns;
      }
      if (!data || data.hour.length !== size) throw Error("Prepare data first");
      if (op === "compare") {
        session.release();
        const report = await compare(data, query, repeats, create, cancelled,
          (step, total) => send({ type: "progress", id, fraction: step / total }));
        send({ type: "report", id, report });
      } else {
        const result = await analyze(data, query, backend, session.create, cancelled);
        send({ type: "result", id, result, prepareMs, size });
      }
    } catch (error) {
      session.release();
      send({ type: "error", id, message: String(error) });
    }
  }
  async function receive(request: Request) {
    next = { request, version: ++generation };
    if (running) return;
    running = true;
    try {
      while (next) {
        const job = next;
        next = undefined;
        await execute(job.request, job.version);
      }
    } finally { running = false; }
  }
  return { receive, reset };
}
