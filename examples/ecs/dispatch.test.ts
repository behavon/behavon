import Behavon, { type Model, type Signal } from "behavon";
import { describe, expect, it } from "vitest";

interface TickContext {
  speed: number;
  accelerate(): void;
  replaceSecond(): void;
}

type System = (context: TickContext) => void;

interface SystemPort {
  run: Signal<[context: TickContext]>;
}

const systemPort = Behavon.createPort<SystemPort>({ run: Behavon.SignalType() });

const SystemModel: Model<System, undefined, SystemPort> = (run) => {
  const callback = Behavon.useCallback((context: TickContext) => run(context), [run]);
  Behavon.useSignal(systemPort, "run", callback);
  Behavon.useExport(systemPort, "run");
  return undefined;
};

interface SchedulerPort {
  tick: Signal<[id: number]>;
}

const schedulerPort = Behavon.createPort<SchedulerPort>({ tick: Behavon.SignalType() });

interface SchedulerInput {
  systems: readonly System[];
  replacement: System;
  commit(id: number, speed: number): void;
}

const SchedulerModel: Model<SchedulerInput, undefined, SchedulerPort> = ({ systems, replacement, commit }) => {
  const [active, setAt] = Behavon.useArrayState(systems);
  const [speed, setSpeed] = Behavon.useState(1);
  const [lastTick, setLastTick] = Behavon.useState(0);
  const tick = Behavon.useCallback((id: number) => {
    const context: TickContext = {
      speed,
      accelerate: () => setSpeed((value) => value + 1),
      replaceSecond: () => setAt([1], () => replacement),
    };
    for (const run of active) run(context);
    setLastTick(id);
  }, [active, replacement, setAt, setLastTick, setSpeed, speed]);
  Behavon.useSignal(schedulerPort, "tick", tick);
  Behavon.useExport(schedulerPort, "tick");
  Behavon.useEffect(() => commit(lastTick, speed), [commit, lastTick, speed]);
  return undefined;
};

describe.each(["callback", "signal"] as const)("ECS %s registration", (registration) => {
  it("uses the committed system order and speed until the next model evaluation", async () => {
    const calls: string[] = [];
    let first = true;
    const a: System = (context) => {
      calls.push("A");
      if (!first) return;
      first = false;
      context.replaceSecond();
      context.accelerate();
    };
    const b: System = ({ speed }) => { calls.push(`B:${speed}`); };
    const c: System = ({ speed }) => { calls.push(`C:${speed}`); };
    const systems = [a, b, c];
    const models = registration === "signal"
      ? systems.map((run) => Behavon.createModel(SystemModel, run))
      : [];
    const [runA, runB, runC] = registration === "signal" ? models.map((model) => model.run) : systems;
    const commits: Array<[number, number]> = [];
    let expected = 0;
    let resolveCommit: () => void;
    const scheduler = Behavon.createModel(SchedulerModel, {
      systems: [runA, runB],
      replacement: runC,
      commit(id, speed) {
        commits.push([id, speed]);
        if (expected !== 0 && id === expected) resolveCommit();
      },
    });
    const committed = (id: number) => new Promise<void>((resolve) => {
      expected = id;
      resolveCommit = resolve;
    });
    try {
      expect(commits).toEqual([[0, 1]]);
      const second = committed(2);
      scheduler.tick(1);
      scheduler.tick(2);
      expect(calls).toEqual(["A", "B:1", "A", "B:1"]);
      expect(commits).toEqual([[0, 1]]);
      await second;
      expect(commits).toEqual([[0, 1], [2, 2]]);

      const third = committed(3);
      scheduler.tick(3);
      await third;
      expect(calls).toEqual(["A", "B:1", "A", "B:1", "A", "C:2"]);
      expect(commits).toEqual([[0, 1], [2, 2], [3, 2]]);
    } finally {
      scheduler.dispose();
      for (const model of models) model.dispose();
    }
  });
});
