import { createStore } from "zustand/vanilla";
import { band, edit, increment, initial, reduceTotals, sensorReading, type Factory } from "./types";
import { bankDriver, independent, panelDriver, sensorObservers, type Balances, type Panels } from "./contracts";
import { coordinated, type Channel } from "./contracts";

function channel<T>(value: T): Channel<T> {
  const store = createStore<T>(() => value);
  return { get: store.getState, set: next => store.setState(next, true), subscribe: store.subscribe };
}

export function zustandPanels(size: number, central: boolean): Panels {
  if (!central) return independent(size, () => channel(0));
  const store = createStore<Record<number, number>>(() => ({}));
  return {
    get: key => store.getState()[key] ?? 0,
    set: (key, value) => store.setState({ [key]: value }),
    subscribe: (_, listener) => store.subscribe(listener),
  };
}

export const createZustand: Factory = job => {
  const { scenario, variant, metrics, size } = job;
  if (scenario === "pure-updates") {
    const store = createStore(() => initial);
    let final = NaN;
    return {
      step(i) {
        const state = store.getState();
        const value = increment(i);
        if (variant === "C") store.setState(reduceTotals(state, { value }), true);
        else {
          const count = state.count + 1;
          const sum = state.sum + value;
          store.setState({ count, sum, peak: 0, checksum: Math.round(sum / count * 100) + sum }, true);
        }
      },
      finish() { final = store.getState().checksum; },
      read: () => final,
    };
  }
  if (scenario === "high-freq-boundary") {
    const store = createStore(() => ({ values: [] as number[], display: 20 }));
    const read = () => store.getState().display;
    const dispose = sensorObservers(job, store.subscribe, read);
    return {
      step(i) {
        const values = [...store.getState().values.slice(-9), sensorReading(i)];
        store.setState({ values, display: band(values, 1) }, true);
      },
      read, dispose,
    };
  }
  if (scenario === "isolated-concerns" || scenario === "subscriber-fanout") return panelDriver(job, zustandPanels);
  if (scenario === "incremental-array") {
    const store = createStore(() => ({
      rows: Array.from({ length: size }, () => Array<number>(10).fill(1)),
      total: variant === "A" ? size : size * 10,
    }));
    const dispose = variant === "C" ? store.subscribe(() => {
      metrics.checks++;
      metrics.notifications++;
    }) : undefined;
    return {
      step(i) {
        const { row, col, value } = edit(i, size);
        const state = store.getState();
        const before = state.rows[row];
        const nextRow = before.slice();
        nextRow[col] = value;
        const nextRows = state.rows.slice();
        nextRows[row] = nextRow;
        const delta = variant === "A" ? Math.max(...nextRow) - Math.max(...before) : value - before[col];
        if (variant === "A") metrics.rows++;
        store.setState({ rows: nextRows, total: state.total + delta }, true);
      },
      read: () => store.getState().total,
      dispose,
    };
  }
  const bank = channel<Balances>([10000, 10000, 0]);
  if (variant === "A") return bankDriver(coordinated([channel(10000), channel(10000)], bank), job);
  return bankDriver({
    ...bank,
    transfer(delta) {
      const [a,b,count] = bank.get();
      if (a >= delta && b >= -delta) bank.set([a - delta, b + delta, variant === "C" ? count + 1 : 0]);
    },
  }, job);
};
