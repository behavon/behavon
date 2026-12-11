import { amount, target, type Driver, type Workload } from "./types";

export interface Channel<T> {
  get(): T;
  set(value: T): void;
  subscribe(listener: () => void): () => void;
  dispose?(): void;
}

export interface Panels {
  get(index: number): number;
  set(index: number, value: number): void;
  subscribe(index: number, listener: () => void): () => void;
  dispose?(): void;
}

export function independent(size: number, create: () => Channel<number>): Panels {
  const stores = Array.from({ length: size }, create);
  return {
    get: index => stores[index].get(),
    set: (index, value) => stores[index].set(value),
    subscribe: (index, listener) => stores[index].subscribe(listener),
    dispose: () => stores.forEach(store => store.dispose?.()),
  };
}

export function panelDriver(job: Workload, make: (count: number, central: boolean) => Panels): Driver {
  const { size, scenario, variant, metrics } = job;
  const grouped = scenario === "subscriber-fanout" && variant === "A";
  const pull = scenario === "isolated-concerns" && variant === "B";
  const count = grouped ? Math.min(size, 8) : size;
  const panels = make(count, variant === "C");
  let active = 0;
  let lastInput = 0;
  const off = pull ? [] : Array.from({ length: size }, (_, observer) => {
    const key = observer % count;
    let previous = 0;
    return panels.subscribe(key, () => {
      metrics.checks++;
      const value = panels.get(key);
      if (previous === value) return;
      previous = value;
      metrics.notifications++;
      if (active !== key) metrics.unrelated++;
      if (value !== lastInput) metrics.wrong++;
    });
  });
  return {
    step(i) {
      lastInput = i;
      active = target(i, size);
      panels.set(active, i);
      if (pull && panels.get(active) !== i) metrics.wrong++;
    },
    read() {
      // Check untouched keys as well as the last writer, independently of target().
      const width = Math.min(8, size);
      for (let k = 0; k < count; k++) {
        const expected = k >= width || k >= lastInput ? 0 :
          k + 1 + Math.floor((lastInput - k - 1) / width) * width;
        if (panels.get(k) !== expected) return NaN;
      }
      return panels.get(active);
    },
    dispose() { off.forEach(stop => stop()); panels.dispose?.(); },
  };
}

export type Balances = readonly [number, number, number];
export interface Bank {
  get(): Balances;
  subscribe(listener: () => void): () => void;
  transfer(delta: number): void;
  accounts?: readonly Pick<Channel<number>, "get" | "subscribe">[];
  dispose?(): void;
}

// The receiving account changes first. A refusal must undo that credit.
// Only publish the pair to the two settlement observers after a successful debit.
export function coordinated(accounts: [Channel<number>, Channel<number>], settled: Channel<Balances>): Bank {
  return {
    accounts, get: settled.get, subscribe: settled.subscribe,
    transfer(delta) {
      const [a, b] = accounts;
      const [from, to] = delta > 0 ? [a, b] : [b, a];
      const credit = Math.abs(delta);
      const old = to.get();
      to.set(old + credit);
      if (from.get() < credit) {
        to.set(old);
        return;
      }
      from.set(from.get() - credit);
      settled.set([a.get(), b.get(), 0]);
    },
  };
}

export function bankDriver(bank: Bank, { variant, metrics }: Workload): Driver {
  if ((variant === "A") !== Boolean(bank.accounts)) throw Error("Wrong account ownership");
  let i = 0;
  let prior: Balances = bank.get();
  let notices = 0;
  const observe = () => {
    const [a, b] = bank.get();
    metrics.checks++;
    if (a + b !== 20000) metrics.glitches++;
    if (a !== prior[0] || b !== prior[1]) {
      metrics.notifications++;
      notices++;
    }
  };
  const off = [bank.subscribe(() => observe()), bank.subscribe(() => observe())];
  const raw = bank.accounts;
  if (raw) {
    const check = () => {
      if (raw[0].get() + raw[1].get() !== 20000) {
        if (i % 5 === 0) metrics.rawFailure++;
        else metrics.rawSuccess++;
      }
    };
    off.push(raw[0].subscribe(check), raw[1].subscribe(check));
  }
  return {
    step(index) {
      i = index;
      notices = 0;
      bank.transfer(i % 2 ? amount(i) : -amount(i));
      const current = bank.get();
      const [a, b, audit] = current;
      const changed = a !== prior[0] || b !== prior[1];
      if (changed) metrics.accepted++;
      else metrics.rejected++;
      const delta = i % 5 === 0 ? 0 : i % 2 ? 1 : -1;
      if (a !== prior[0] - delta || b !== prior[1] + delta ||
          notices !== (delta ? 2 : 0) || (raw && (raw[0].get() !== a || raw[1].get() !== b)) ||
          (variant === "C" && audit !== metrics.accepted)) metrics.wrong++;
      metrics.audit = audit;
      prior = current;
    },
    read() { return prior[0] * 100_000 + prior[1]; },
    dispose() { off.forEach(stop => stop()); bank.dispose?.(); },
  };
}

export function sensorObservers(job: Workload, subscribe: Channel<number>["subscribe"], read: () => number) {
  const { metrics, variant } = job;
  let last = 20;
  let alert = false;
  const off = variant === "B" ? [] : [subscribe(() => {
    metrics.checks++;
    const value = read();
    if (last !== value) metrics.notifications++;
    last = value;
  })];
  if (variant === "C") off.push(subscribe(() => {
    metrics.checks++;
    const next = read() >= 23;
    if (alert !== next) metrics.notifications++;
    alert = next;
  }));
  return () => off.forEach(stop => stop());
}
