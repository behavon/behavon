import Behavon, {
  type Model,
  type ModelInstance,
  type StateSetter,
  type StateUpdate,
} from "./index.js";
import { subscribeUncaughtError } from "./internal/report-error.js";
import type { Scheduler } from "./time.js";

type SetImmediateFn = ((callback: () => void) => unknown) & {
  clock?: unknown;
  _isMockFunction?: boolean;
};

interface HostTimers {
  setImmediate?: SetImmediateFn;
  MessageChannel?: typeof MessageChannel;
}

const hostTimers = globalThis as unknown as HostTimers;
const nativeSetImmediate = typeof hostTimers.setImmediate === "function" ? hostTimers.setImmediate : undefined;
const NativeMessageChannel = typeof hostTimers.MessageChannel === "function" ? hostTimers.MessageChannel : undefined;
const nativeSetTimeout = setTimeout;

function isUnfakedSetImmediate(fn: SetImmediateFn | undefined): fn is SetImmediateFn {
  if (typeof fn !== "function") return false;
  return fn.clock === undefined && fn._isMockFunction === undefined;
}

/**
 * Wait one real macrotask so pending microtasks, scheduled Model re-evaluations,
 * and Effects have all run. Works even when fake timers are enabled.
 */
export function drain(): Promise<void> {
  if (isUnfakedSetImmediate(nativeSetImmediate)) {
    return new Promise<void>((resolve) => {
      nativeSetImmediate(resolve);
    });
  }
  if (NativeMessageChannel !== undefined) {
    return new Promise<void>((resolve) => {
      const channel = new NativeMessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        channel.port2.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
  }
  return new Promise<void>((resolve) => {
    nativeSetTimeout(resolve, 0);
  });
}

export interface VirtualClock extends Scheduler {
  advanceBy(ms: number): Promise<number>;
  advanceTo(time: number): Promise<number>;
  jumpTo(time: number): void;
  nextDue(): number | undefined;
  readonly pending: number;
}

interface ScheduledJob {
  due: number;
  order: number;
  run: () => void;
  live: boolean;
}

export function createVirtualClock(start = 0): VirtualClock {
  if (!Number.isFinite(start)) {
    throw new RangeError("Behavon virtual clock start time must be finite");
  }
  let now = start;
  let nextOrder = 0;
  const jobs: ScheduledJob[] = [];

  const compact = () => {
    for (let i = jobs.length - 1; i >= 0; i--) {
      if (!jobs[i].live) jobs.splice(i, 1);
    }
  };

  const clock: VirtualClock = {
    now() {
      return now;
    },
    scheduleAt(dueAt: number, callback: () => void): () => void {
      if (!Number.isFinite(dueAt)) {
        throw new RangeError("Behavon virtual clock dueAt must be finite");
      }
      const job: ScheduledJob = { due: dueAt, order: nextOrder++, run: callback, live: true };
      jobs.push(job);
      return () => {
        job.live = false;
      };
    },
    async advanceTo(time: number): Promise<number> {
      if (!Number.isFinite(time) || time < now) {
        throw new RangeError("Behavon virtual clock cannot move backwards");
      }
      let fired = 0;
      for (;;) {
        let chosen: ScheduledJob | undefined;
        for (const job of jobs) {
          if (!job.live || job.due > time) continue;
          if (
            chosen === undefined
            || job.due < chosen.due
            || (job.due === chosen.due && job.order < chosen.order)
          ) {
            chosen = job;
          }
        }
        if (chosen === undefined) break;
        chosen.live = false;
        if (chosen.due > now) now = chosen.due;
        chosen.run();
        fired += 1;
        await drain();
      }
      compact();
      if (time > now) now = time;
      return fired;
    },
    advanceBy(ms: number): Promise<number> {
      if (!Number.isFinite(ms) || ms < 0) {
        throw new RangeError("Behavon virtual clock advanceBy requires a non-negative finite duration");
      }
      return clock.advanceTo(now + ms);
    },
    jumpTo(time: number): void {
      if (!Number.isFinite(time) || time < now) {
        throw new RangeError("Behavon virtual clock cannot move backwards");
      }
      now = time;
    },
    nextDue(): number | undefined {
      let min: number | undefined;
      for (const job of jobs) {
        if (!job.live) continue;
        if (min === undefined || job.due < min) min = job.due;
      }
      return min;
    },
    get pending(): number {
      let count = 0;
      for (const job of jobs) {
        if (job.live) count += 1;
      }
      return count;
    },
  };

  return clock;
}

export interface StepResult<Output> {
  readonly output: Output;
  readonly previous: Output;
  readonly changed: boolean;
}

export interface TestDriver<Input, Output, Port extends object = object> {
  readonly ref: ModelInstance<Input, Output, Port>;
  readonly output: Output;
  readonly alive: boolean;
  step(action?: () => void | PromiseLike<void>): Promise<StepResult<Output>>;
  setInput(next: StateUpdate<Input>): void;
  dispose(): void;
}

interface ProbeSink<Input, Output> {
  output: Output | undefined;
  commits: number;
  setInput: StateSetter<Input> | undefined;
  ready: boolean;
}

interface ProbeInput<Input, Output, Port extends object> {
  readonly target: ModelInstance<Input, Output, Port>;
  readonly sink: ProbeSink<Input, Output>;
}

const BehavonTestProbe: Model<ProbeInput<unknown, unknown, object>, undefined> = (input) => {
  const [output, setInput] = Behavon.useModel(input.target);
  Behavon.useEffect(() => {
    input.sink.output = output;
    input.sink.setInput = setInput;
    input.sink.commits += 1;
    input.sink.ready = true;
  }, [output, setInput, input.sink]);
  return undefined;
};

function isInstanceAlive(instance: ModelInstance<unknown, unknown, object>): boolean {
  try {
    Behavon.getInterface(instance);
    return true;
  } catch {
    return false;
  }
}

export function createTestDriver<Input, Output, Port extends object = object>(
  model: Model<Input, Output, Port>,
  input: NoInfer<Input>,
): TestDriver<Input, Output, Port> {
  const target = Behavon.createModel(model, input);
  const sink: ProbeSink<Input, Output> = {
    output: undefined,
    commits: 0,
    setInput: undefined,
    ready: false,
  };

  let probe: ModelInstance<ProbeInput<unknown, unknown, object>, undefined, object>;
  try {
    probe = Behavon.createModel(BehavonTestProbe, {
      target: target as ModelInstance<unknown, unknown, object>,
      sink: sink as ProbeSink<unknown, unknown>,
    });
  } catch (error) {
    if (isInstanceAlive(target as ModelInstance<unknown, unknown, object>)) {
      target.dispose();
    }
    throw error;
  }

  let disposed = false;
  let stepping = false;
  let prevOutput = sink.output as Output;
  let prevCommits = sink.commits;

  const isTargetAlive = () => !disposed && isInstanceAlive(target as ModelInstance<unknown, unknown, object>);

  return {
    ref: target,
    get output(): Output {
      return sink.output as Output;
    },
    get alive(): boolean {
      return isTargetAlive();
    },
    setInput(next: StateUpdate<Input>): void {
      if (!isTargetAlive()) {
        throw new Error("Behavon test driver cannot setInput: the target Model is disposed");
      }
      sink.setInput!(next);
    },
    async step(action?: () => void | PromiseLike<void>): Promise<StepResult<Output>> {
      if (!isTargetAlive()) {
        throw new Error("Behavon test driver cannot step: the target Model is disposed");
      }
      if (stepping) {
        throw new Error("Behavon test driver cannot run concurrent step() calls");
      }
      stepping = true;
      const capturedErrors: unknown[] = [];
      const unsubscribe = subscribeUncaughtError((error) => {
        if (!capturedErrors.some((prev) => Object.is(prev, error))) {
          capturedErrors.push(error);
        }
      });

      let actionFailed = false; // A flag, because the action may throw undefined.
      let actionError: unknown;

      try {
        if (action !== undefined) {
          try {
            await action();
          } catch (error) {
            actionFailed = true;
            actionError = error;
          }
        }
        await drain();
        if (!isInstanceAlive(target as ModelInstance<unknown, unknown, object>) && isInstanceAlive(probe)) {
          await drain();
        }
        // A failed commit inside the action both throws and reports the same error object.
        const errors = actionFailed
          ? [actionError, ...capturedErrors.filter((error) => !Object.is(error, actionError))]
          : capturedErrors;
        if (errors.length === 1) {
          throw errors[0];
        }
        if (errors.length > 1) {
          throw new AggregateError(errors, "Multiple errors occurred during step()");
        }
        const previous = prevOutput;
        const output = sink.output as Output;
        const changed = sink.commits !== prevCommits;
        prevOutput = output;
        prevCommits = sink.commits;
        return { output, previous, changed };
      } finally {
        unsubscribe();
        stepping = false;
        if (!isInstanceAlive(target as ModelInstance<unknown, unknown, object>) && isInstanceAlive(probe)) {
          try {
            probe.dispose();
          } catch {
            // Ignore if already disposed.
          }
        }
      }
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (isInstanceAlive(probe)) {
        probe.dispose();
      }
      if (isInstanceAlive(target as ModelInstance<unknown, unknown, object>)) {
        target.dispose();
      }
    },
  };
}
