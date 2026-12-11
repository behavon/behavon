import Behavon, { type Signal, type Model } from "./index.js";

export interface Clock { now(): number }
export interface Scheduler extends Clock {
  scheduleAt(dueAt: number, callback: () => void): () => void;
}

const system: Scheduler = {
  now: () => performance.now(),
  scheduleAt(dueAt, callback) {
    const timer = setTimeout(callback, Math.min(2147483647, Math.max(0, Math.ceil(dueAt - system.now()))));
    return () => clearTimeout(timer);
  },
};

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError("Expected a finite time");
  return value;
}

function createTimer(clock: Scheduler) {
  let generation = 0;
  let delivering: number | undefined;
  let cancel: (() => void) | undefined;
  let last = -Infinity;
  const now = () => {
    const time = finite(clock.now());
    if (time < last) throw new RangeError("Clock moved backwards");
    return last = time;
  };
  const stop = () => {
    generation++;
    const release = cancel;
    cancel = undefined;
    release?.();
  };
  const arm = (due: number, fire: (at: number, current: () => boolean) => void) => {
    finite(due);
    stop();
    const id = generation;
    cancel = clock.scheduleAt(due, () => {
      if (id !== generation) return;
      cancel = undefined;
      const ticket = ++generation;
      const at = now();
      if (at < due) arm(due, fire);
      else {
        // A listener can stop or restart this generation before delivery returns.
        delivering = ticket;
        try { fire(at, () => ticket === generation); }
        finally { if (delivering === ticket) delivering = undefined; }
      }
    });
  };
  return { arm, now, stop, running: () => cancel !== undefined || delivering === generation };
}

export interface DeadlinePort {
  armAt: Signal<readonly [number]>;
  cancel: Signal<readonly []>;
  expired: Signal<readonly [{ dueAt: number; now: number }]>;
}
const deadline = Behavon.createPort<DeadlinePort>({
  armAt: Behavon.SignalType(), cancel: Behavon.SignalType(), expired: Behavon.SignalType(),
});
export const Deadline: Model<{ scheduler?: Scheduler }, undefined, DeadlinePort> = (input) => {
  const scheduler = input.scheduler ?? system;
  const timer = Behavon.useMemo(() => createTimer(scheduler), [scheduler]);
  const armed = Behavon.useMemo((): { dueAt: number | undefined } => ({ dueAt: undefined }), []);
  const notify = Behavon.useCallback(() => {}, []);
  const expired = Behavon.useSignal(deadline, "expired", notify);
  const arm = Behavon.useCallback((dueAt: number) => {
    timer.arm(dueAt, now => {
      armed.dueAt = undefined;
      expired({ dueAt, now });
    });
    armed.dueAt = dueAt;
  }, [timer, expired, armed]);
  const cancel = Behavon.useCallback(() => {
    armed.dueAt = undefined;
    timer.stop();
  }, [timer, armed]);
  // A replaced scheduler gets its own timer, so a reservation still waiting moves to it.
  Behavon.useEffect(() => {
    if (armed.dueAt !== undefined) arm(armed.dueAt);
    return timer.stop;
  }, [timer, armed, arm]);
  Behavon.useSignal(deadline, "armAt", arm);
  Behavon.useSignal(deadline, "cancel", cancel);
  Behavon.useExport(deadline, "expired");
  Behavon.useExport(deadline, "armAt");
  Behavon.useExport(deadline, "cancel");
  return undefined;
};

export interface HeartbeatPort {
  start: Signal<readonly []>;
  stop: Signal<readonly []>;
  tick: Signal<readonly [{ scheduledAt: number; sequence: number; now: number }]>;
}
const heartbeat = Behavon.createPort<HeartbeatPort>({
  start: Behavon.SignalType(), stop: Behavon.SignalType(), tick: Behavon.SignalType(),
});
export const Heartbeat: Model<{ intervalMs: number; scheduler?: Scheduler }, undefined, HeartbeatPort> = (input) => {
  const scheduler = input.scheduler ?? system;
  const interval = finite(input.intervalMs);
  if (interval <= 0) throw new RangeError("intervalMs must be positive");
  const timer = Behavon.useMemo(() => createTimer(scheduler), [scheduler]);
  const resume = Behavon.useMemo(() => ({ pending: false }), []);
  const notify = Behavon.useCallback(() => {}, []);
  const tick = Behavon.useSignal(heartbeat, "tick", notify);
  const start = Behavon.useCallback(() => {
    if (timer.running()) return;
    const origin = timer.now();
    const dueAt = (n: number) => origin + n * interval;
    const latest = (sequence: number, now: number) => {
      const n = Math.max(sequence, Math.floor((now - origin) / interval));
      if (!Number.isSafeInteger(n)) throw new RangeError("Heartbeat sequence overflow");
      // Division can round to either side of the time used by scheduleAt.
      let low = sequence;
      let high = Number.MAX_SAFE_INTEGER;
      if (dueAt(n) > now) {
        high = n - 1;
        if (dueAt(high) <= now) return high;
      } else {
        const following = dueAt(n + 1);
        // Keep the existing precision error in next() for coincident deadlines.
        if (following > now || following === dueAt(n)) return n;
        if (n === high) throw new RangeError("Heartbeat sequence overflow");
        low = n + 1;
        if (dueAt(low + 1) > now || dueAt(low + 1) === following) return low;
      }
      // Near the precision limit, bound the search independently of the delay.
      while (low < high) {
        const mid = low + Math.ceil((high - low) / 2);
        if (dueAt(mid) <= now) low = mid;
        else high = mid - 1;
      }
      return low;
    };
    const next = (sequence: number, after: number) => {
      const due = dueAt(sequence);
      if (!(due > after)) throw new RangeError("Interval is below clock precision");
      timer.arm(due, (now, current) => {
        const n = latest(sequence, now);
        try { tick({ scheduledAt: dueAt(n), now, sequence: n }); }
        finally { if (current()) next(n + 1, now); }
      });
    };
    next(1, origin);
  }, [timer, tick, interval]);
  // The running schedule belongs to the old interval or scheduler, so a change starts a new one.
  Behavon.useEffect(() => {
    if (resume.pending) {
      resume.pending = false;
      start();
    }
    return () => {
      resume.pending = timer.running();
      timer.stop();
    };
  }, [timer, interval, resume, start]);
  const stop = Behavon.useCallback(() => timer.stop(), [timer]);
  Behavon.useSignal(heartbeat, "start", start);
  Behavon.useSignal(heartbeat, "stop", stop);
  Behavon.useExport(heartbeat, "tick");
  Behavon.useExport(heartbeat, "start");
  Behavon.useExport(heartbeat, "stop");
  return undefined;
};
