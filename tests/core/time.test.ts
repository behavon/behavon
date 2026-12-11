import { expect, it, vi } from "vitest";
import Behavon from "behavon";
import { Heartbeat, Deadline, type Scheduler } from "behavon/time";

it("retains a Deadline rearmed during delivery and ignores early or cancelled callbacks", () => {
  let now = 0;
  const jobs: (() => void)[] = [];
  const timer = Behavon.createModel(Deadline, { scheduler: {
    now: () => now,
    scheduleAt(_due, run) { jobs.push(run); return () => {}; },
  } });
  const seen: number[] = [];
  function Observer() {
    const port = Behavon.usePort(timer);
    const receive = Behavon.useCallback(({ dueAt }: { dueAt: number }) => {
      seen.push(dueAt);
      timer.armAt(dueAt + 10);
      if (dueAt === 20) timer.cancel();
    }, []);
    Behavon.useListen(port.expired, receive);
  }
  const owner = Behavon.createModel(Observer, undefined);
  try {
    timer.armAt(10);
    jobs[0]();
    expect(seen).toEqual([]);
    for (const i of [1, 2, 3]) {
      now = i * 10;
      jobs[i]();
    }
    expect(seen).toEqual([10, 20]);
    expect(jobs).toHaveLength(4);
  } finally {
    owner.dispose();
    timer.dispose();
  }
});

it("allows retry after a scheduling failure and rejects a backwards clock", () => {
  let now = 10;
  let attempts = 0;
  const beat = Behavon.createModel(Heartbeat, { intervalMs: 5, scheduler: {
    now: () => now,
    scheduleAt() {
      if (++attempts === 1) throw new Error("schedule failed");
      return () => {};
    },
  } });
  try {
    expect(() => beat.start()).toThrow("schedule failed");
    beat.start();
    beat.stop();
    now = 9;
    expect(() => beat.start()).toThrow("Clock moved backwards");
    expect(attempts).toBe(2);
  } finally {
    beat.dispose();
  }
});

it.each([
  [2 ** 53, 0, "precision"],
  [2 ** 53 - 1, 2 ** 53, "precision"],
  [0, 2 ** 53, "overflow"],
  [0, NaN, "finite"],
  [0, Infinity, "finite"],
  [0, -1, "backwards"],
] as const)("guards Heartbeat clock limits from %d to %d", (origin, at, error) => {
  let now: number = origin;
  const jobs: (() => void)[] = [];
  const beat = Behavon.createModel(Heartbeat, { intervalMs: 1, scheduler: {
    now: () => now,
    scheduleAt(_, run) { jobs.push(run); return () => { jobs.pop(); }; },
  } });
  try {
    if (origin === 2 ** 53) expect(() => beat.start()).toThrow(error);
    else {
      beat.start();
      now = at;
      expect(jobs.shift()!).toThrow(error);
    }
    expect(jobs).toHaveLength(0);
  } finally {
    beat.dispose();
  }
});

it.each([
  [0, 0.1, 4.299999999999999, 42, 4.2, 4.3],
  [0, 0.1, 4.3, 43, 4.3, 4.4],
  [0, 0.1, 4.300000000000001, 43, 4.3, 4.4],
  [0, 0.1, 1.7, 16, 1.6, 1.7000000000000002],
  [0, 0.1, 1.7000000000000002, 17, 1.7000000000000002, 1.8],
  [1, 0.1, 7.8, 67, 7.7, 7.800000000000001],
  [0, 1, 1e12, 1e12, 1e12, 1e12 + 1],
])("selects the latest Heartbeat from %d every %d at %d", (origin, intervalMs, at, n, due, next) => {
  let now = origin;
  const jobs: { due: number; run: () => void }[] = [];
  const beat = Behavon.createModel(Heartbeat, { intervalMs, scheduler: {
    now: () => now,
    scheduleAt(due, run) {
      jobs.push({ due, run });
      return () => { jobs.pop(); };
    },
  } });
  const seen: number[][] = [];
  const observer = Behavon.createModel(function Observer() {
    const port = Behavon.usePort(beat);
    const receive = Behavon.useCallback((e: { sequence: number; scheduledAt: number; now: number }) => {
      seen.push([e.sequence, e.scheduledAt, e.now]);
    }, []);
    Behavon.useListen(port.tick, receive);
  }, undefined);
  try {
    beat.start();
    const early = jobs.shift()!;
    early.run();
    expect(seen).toEqual([]);
    expect(jobs.map(j => j.due)).toEqual([early.due]);
    now = at;
    const first = jobs.shift()!;
    first.run();
    first.run();
    expect(seen).toEqual([[n, due, at]]);
    expect(jobs.map(j => j.due)).toEqual([next]);
    now = next;
    jobs.shift()!.run();
    expect(seen).toEqual([[n, due, at], [n + 1, next, next]]);
    const stale = jobs[0];
    beat.stop();
    stale.run();
    expect(jobs).toHaveLength(0);
    expect(seen).toHaveLength(2);
  } finally {
    observer.dispose();
    beat.dispose();
  }
});

it.each([
  ["none", 2000, 1000], ["start", 2000, 1000], ["stop", 0, 1000], ["dispose", 0, 1000],
  ["start", 4.4, 0.1], ["stop-start-start", 4.3 + 0.1, 0.1], ["start-throw", 4.4, 0.1],
  ["stop", 0, 0.1], ["dispose", 0, 0.1],
  ["start-stop", 0, 1000], ["stop-start-start", 2210, 1000], ["throw", 2000, 1000],
  ["start-throw", 2000, 1000], ["stop-throw", 0, 1000],
] as const)("handles %s during Heartbeat delivery (next %d, interval %s)", (action, due, intervalMs) => {
  let now = 0;
  const jobs: { due: number; run: () => void; cancel: ReturnType<typeof vi.fn> }[] = [];
  const scheduler: Scheduler = {
    now: () => now,
    scheduleAt(at, run) {
      const cancel = vi.fn();
      jobs.push({ due: at, run, cancel });
      return cancel;
    },
  };
  const fractional = intervalMs === 0.1;
  const beat = Behavon.createModel(Heartbeat, { intervalMs, scheduler });
  const seen: number[][] = [];
  const observers = action.split("-").map((op, index) => {
    function Observer() {
      const port = Behavon.usePort(beat);
      const receive = Behavon.useCallback((event: { sequence: number; scheduledAt: number; now: number }) => {
        if (index === 0) seen.push([event.sequence, event.scheduledAt, event.now]);
        if (seen.length !== 1) return;
        if (op === "start") beat.start();
        if (op === "stop") beat.stop();
        if (op === "dispose") beat.dispose();
        if (op === "throw") throw new Error("tick failed");
      }, []);
      Behavon.useListen(port.tick, receive);
    }
    return Behavon.createModel(Observer, undefined);
  });
  try {
    beat.start();
    now = fractional ? 4.3 : 1210;
    if (action.endsWith("throw")) expect(jobs[0].run).toThrow("tick failed");
    else jobs[0].run();
    jobs[0].run();
    expect(seen).toEqual(fractional ? [[43, 4.3, 4.3]] : [[1, 1000, 1210]]);
    expect(jobs.map(job => job.due)).toEqual(due ? [intervalMs, due] : [intervalMs]);
    if (due) {
      now = due;
      jobs[1].run();
      const restarted = action.includes("stop");
      expect(seen[1]).toEqual([restarted ? 1 : fractional ? 44 : 2, due, due]);
      expect(jobs[2].due).toBe(restarted ? seen[0][2] + 2 * intervalMs : fractional ? 4.5 : 3000);
      beat.stop();
      expect(jobs[2].cancel).toHaveBeenCalledOnce();
    }
  } finally {
    for (const observer of observers) observer.dispose();
    if (action !== "dispose") beat.dispose();
  }
});

it("skips missed periods and invalidates old deadline callbacks", () => {
  let now = 0;
  const jobs: Array<{ due: number; run: () => void; cancel: () => void }> = [];
  const scheduler: Scheduler = {
    now: () => now,
    scheduleAt(due, run) {
      const cancel = vi.fn();
      jobs.push({ due, run, cancel });
      return cancel;
    },
  };
  const beat = Behavon.createModel(Heartbeat, { scheduler, intervalMs: 1000 });
  const due = Behavon.createModel(Deadline, { scheduler });
  const received: number[] = [];
  function Owner() {
    const tick = Behavon.usePort(beat);
    const deadline = Behavon.usePort(due);
    const record = Behavon.useCallback(({ sequence }: { sequence: number }) => { received.push(sequence); }, []);
    const expire = Behavon.useCallback(() => { received.push(-1); }, []);
    Behavon.useListen(tick.tick, record);
    Behavon.useListen(deadline.expired, expire);
    return undefined;
  }
  const owner = Behavon.createModel(Owner, undefined);
  beat.start();
  beat.start();
  expect(jobs).toHaveLength(1);
  now = 4210;
  jobs[0].run();
  expect(jobs[1].due).toBe(5000);
  beat.stop();
  due.armAt(6000);
  due.armAt(6000);
  now = 6000;
  jobs[1].run();
  jobs[2].run();
  jobs[3].run();
  jobs[3].run();
  expect(received).toEqual([4, -1]);
  due.armAt(7000);
  owner.dispose();
  due.dispose();
  beat.dispose();
  expect(jobs[4].cancel).toHaveBeenCalledOnce();
  jobs[4].run();
});

it("runs the default scheduler asynchronously and cancels on disposal", async () => {
  const timer = Behavon.createModel(Deadline, {});
  const observed: number[] = [];
  function Owner() {
    const source = Behavon.usePort(timer);
    const report = Behavon.useCallback(({ dueAt }: { dueAt: number }) => { observed.push(dueAt); }, []);
    Behavon.useListen(source.expired, report);
    return undefined;
  }
  const owner = Behavon.createModel(Owner, undefined);
  timer.armAt(0);
  expect(observed).toEqual([]);
  await new Promise(resolve => setTimeout(resolve, 10));
  expect(observed).toEqual([0]);
  timer.armAt(1);
  timer.dispose();
  await new Promise(resolve => setTimeout(resolve, 10));
  expect(observed).toEqual([0]);
  owner.dispose();
});

function virtualScheduler() {
  let now = 0;
  let jobs: { due: number; run: () => void; live: boolean }[] = [];
  const scheduler: Scheduler = {
    now: () => now,
    scheduleAt(due, run) {
      const job = { due, run, live: true };
      jobs.push(job);
      return () => { job.live = false; };
    },
  };
  return {
    scheduler,
    pending: () => jobs.filter(job => job.live).length,
    advance(to: number) {
      now = to;
      for (const job of jobs.splice(0)) {
        if (!job.live) continue;
        if (job.due <= now) job.run();
        else jobs.push(job);
      }
    },
  };
}
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

function heartbeatOwner(input: { intervalMs: number; scheduler: Scheduler }) {
  const beat = Behavon.createModel(Heartbeat, input);
  const seen: string[] = [];
  let setInput!: (next: { intervalMs: number; scheduler: Scheduler }) => void;
  const owner = Behavon.createModel(function Owner() {
    const port = Behavon.usePort(beat);
    const [, set] = Behavon.useModel(beat);
    const receive = Behavon.useCallback((e: { sequence: number; now: number }) => {
      seen.push(e.sequence + "@" + e.now);
    }, []);
    Behavon.useListen(port.tick, receive);
    Behavon.useEffect(() => { setInput = set; }, [set]);
  }, undefined);
  return {
    beat, seen,
    async change(next: { intervalMs: number; scheduler: Scheduler }) { setInput(next); await settle(); },
    dispose() { owner.dispose(); beat.dispose(); },
  };
}

it("restarts a running Heartbeat with the new interval", async () => {
  const time = virtualScheduler();
  const h = heartbeatOwner({ intervalMs: 100, scheduler: time.scheduler });
  try {
    h.beat.start();
    time.advance(100);
    expect(h.seen).toEqual(["1@100"]);
    await h.change({ intervalMs: 50, scheduler: time.scheduler });
    expect(time.pending()).toBe(1);
    time.advance(149);
    expect(h.seen).toEqual(["1@100"]);
    time.advance(150);
    time.advance(200);
    // The restart counts from the change, like stop() followed by start().
    expect(h.seen).toEqual(["1@100", "1@150", "2@200"]);
    h.beat.stop();
    expect(time.pending()).toBe(0);
  } finally {
    h.dispose();
  }
});

it("restarts a running Heartbeat on a replaced scheduler", async () => {
  const before = virtualScheduler();
  const after = virtualScheduler();
  const h = heartbeatOwner({ intervalMs: 100, scheduler: before.scheduler });
  try {
    h.beat.start();
    before.advance(100);
    after.advance(1000);
    await h.change({ intervalMs: 100, scheduler: after.scheduler });
    expect([before.pending(), after.pending()]).toEqual([0, 1]);
    before.advance(200);
    after.advance(1100);
    expect(h.seen).toEqual(["1@100", "1@1100"]);
  } finally {
    h.dispose();
  }
});

it("does not start a stopped Heartbeat on an interval change", async () => {
  const time = virtualScheduler();
  const h = heartbeatOwner({ intervalMs: 100, scheduler: time.scheduler });
  try {
    await h.change({ intervalMs: 50, scheduler: time.scheduler });
    expect(time.pending()).toBe(0);
    h.beat.start();
    time.advance(100);
    h.beat.stop();
    await h.change({ intervalMs: 20, scheduler: time.scheduler });
    time.advance(300);
    expect(time.pending()).toBe(0);
    expect(h.seen).toEqual(["2@100"]);
  } finally {
    h.dispose();
  }
});

it("keeps a running Heartbeat stopped when stop() follows the input change", async () => {
  const time = virtualScheduler();
  const h = heartbeatOwner({ intervalMs: 100, scheduler: time.scheduler });
  try {
    h.beat.start();
    const changed = h.change({ intervalMs: 50, scheduler: time.scheduler });
    h.beat.stop();
    await changed;
    expect(time.pending()).toBe(0);
  } finally {
    h.dispose();
  }
});

it("keeps an armed Deadline when the scheduler changes", async () => {
  const before = virtualScheduler();
  const after = virtualScheduler();
  const timer = Behavon.createModel(Deadline, { scheduler: before.scheduler });
  const seen: { dueAt: number; now: number }[] = [];
  let setInput!: (next: { scheduler: Scheduler }) => void;
  const owner = Behavon.createModel(function Owner() {
    const port = Behavon.usePort(timer);
    const [, set] = Behavon.useModel(timer);
    const receive = Behavon.useCallback((e: { dueAt: number; now: number }) => { seen.push(e); }, []);
    Behavon.useListen(port.expired, receive);
    Behavon.useEffect(() => { setInput = set; }, [set]);
  }, undefined);
  try {
    setInput({ scheduler: after.scheduler });
    await settle();
    expect([before.pending(), after.pending()]).toEqual([0, 0]);
    timer.armAt(50);
    setInput({ scheduler: before.scheduler });
    await settle();
    expect([before.pending(), after.pending()]).toEqual([1, 0]);
    before.advance(60);
    expect(seen).toEqual([{ dueAt: 50, now: 60 }]);
    setInput({ scheduler: after.scheduler });
    await settle();
    expect([before.pending(), after.pending()]).toEqual([0, 0]);
    timer.armAt(80);
    timer.cancel();
    setInput({ scheduler: before.scheduler });
    await settle();
    expect([before.pending(), after.pending()]).toEqual([0, 0]);
  } finally {
    owner.dispose();
    timer.dispose();
  }
});

it("restarts a Heartbeat whose interval changes inside a tick listener", async () => {
  const time = virtualScheduler();
  const beat = Behavon.createModel(Heartbeat, { intervalMs: 100, scheduler: time.scheduler });
  const seen: string[] = [];
  const owner = Behavon.createModel(function Owner() {
    const port = Behavon.usePort(beat);
    const [, set] = Behavon.useModel(beat);
    const receive = Behavon.useCallback((e: { sequence: number; now: number }) => {
      seen.push(e.sequence + "@" + e.now);
      if (seen.length === 1) set({ intervalMs: 30, scheduler: time.scheduler });
    }, [set]);
    Behavon.useListen(port.tick, receive);
  }, undefined);
  try {
    beat.start();
    time.advance(100);
    await settle();
    expect(time.pending()).toBe(1);
    time.advance(130);
    time.advance(160);
    expect(seen).toEqual(["1@100", "1@130", "2@160"]);
  } finally {
    owner.dispose();
    beat.dispose();
  }
});
