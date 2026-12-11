import { configureStore, createSlice, type PayloadAction, type Reducer } from "@reduxjs/toolkit";
import { band, edit, increment, initial, reduceTotals, sensorReading, type Factory } from "./types";
import { bankDriver, independent, panelDriver, sensorObservers, type Balances, type Panels } from "./contracts";
import { coordinated, type Channel } from "./contracts";

export function fastStore<T>(reducer: Reducer<T>) {
  return configureStore({ reducer, devTools: false,
    middleware: defaults => defaults({ immutableCheck: false, serializableCheck: false }),
  });
}

export function cardSlice(size: number) {
  return createSlice({
    name: "cards",
    initialState: Array<number>(size).fill(0),
    reducers: {
      set(state, action: PayloadAction<{ index: number; value: number }>) {
        state[action.payload.index] = action.payload.value;
      },
    },
  });
}

const numberSlice = createSlice({
  name: "value", initialState: 0,
  reducers: { set: (_, action: PayloadAction<number>) => action.payload },
});

function numberChannel(start = 0): Channel<number> {
  const store = fastStore(numberSlice.reducer);
  const set = (value: number) => store.dispatch(numberSlice.actions.set(value));
  if (start) set(start);
  return { get: store.getState, set, subscribe: store.subscribe };
}

export function reduxPanels(size: number, central: boolean): Panels {
  if (!central) return independent(size, () => numberChannel());
  const slice = cardSlice(Math.min(size, 8));
  const store = fastStore(slice.reducer);
  return {
    get: index => store.getState()[index] ?? 0,
    set: (index, value) => store.dispatch(slice.actions.set({ index, value })),
    subscribe: (_, listener) => store.subscribe(listener),
  };
}

export const createRedux: Factory = job => {
  const { scenario, variant, size, metrics } = job;
  if (scenario === "pure-updates") {
    const slice = createSlice({
      name: "sum", initialState: initial,
      reducers: {
        add(state, { payload }: PayloadAction<number>) {
          if (variant === "C") return reduceTotals(state, { value: payload });
          state.count++;
          state.sum += payload;
          state.checksum = Math.round(state.sum / state.count * 100) + state.sum;
        },
      },
    });
    const store = fastStore(slice.reducer);
    let final = NaN;
    return {
      step: i => store.dispatch(slice.actions.add(increment(i))),
      finish() { final = store.getState().checksum; },
      read: () => final,
    };
  }
  if (scenario === "high-freq-boundary") {
    const slice = createSlice({
      name: "sensor", initialState: { values: [] as number[], display: 20 },
      reducers: {
        push(state, action: PayloadAction<number>) {
          const values = [...state.values.slice(-9), action.payload];
          return { values, display: band(values, 1) };
        },
      },
    });
    const store = fastStore(slice.reducer);
    const read = () => store.getState().display;
    return {
      step: i => store.dispatch(slice.actions.push(sensorReading(i))),
      read, dispose: sensorObservers(job, store.subscribe, read),
    };
  }
  if (scenario === "isolated-concerns" || scenario === "subscriber-fanout") return panelDriver(job, reduxPanels);
  if (scenario === "incremental-array") {
    const slice = createSlice({
      name: "grid",
      initialState: { rows: Array.from({ length: size }, () => Array<number>(10).fill(1)), total: variant === "A" ? size : size * 10 },
      reducers: {
        update(state, { payload }: PayloadAction<ReturnType<typeof edit>>) {
          const row = state.rows[payload.row];
          const before = variant === "A" ? Math.max(...row) : row[payload.col];
          row[payload.col] = payload.value;
          state.total += (variant === "A" ? Math.max(...row) : payload.value) - before;
        },
      },
    });
    const store = fastStore(slice.reducer);
    let previous = size * 10;
    const dispose = variant === "C" ? store.subscribe(() => {
      metrics.checks++;
      const value = store.getState().total;
      if (value !== previous) metrics.notifications++;
      previous = value;
    }) : undefined;
    return {
      step(i) {
        store.dispatch(slice.actions.update(edit(i, size)));
        if (variant === "A") metrics.rows++;
      },
      read: () => store.getState().total, dispose,
    };
  }

  const slice = createSlice({
    name: "bank", initialState: [10000, 10000, 0] as [number, number, number],
    reducers: {
      settle: (_, { payload }: PayloadAction<Balances>) => [payload[0], payload[1], payload[2]] as [number, number, number],
      transfer(state, { payload }: PayloadAction<number>) {
        if (state[0] < payload || state[1] < -payload) return;
        state[0] -= payload;
        state[1] += payload;
        if (variant === "C") state[2]++;
      },
    },
  });
  const bank = fastStore(slice.reducer);
  const channel = {
    get: bank.getState, subscribe: bank.subscribe,
    set: (pair: Balances) => bank.dispatch(slice.actions.settle(pair)),
  };
  if (variant === "A") return bankDriver(coordinated([numberChannel(10000), numberChannel(10000)], channel), job);
  return bankDriver({ ...channel, transfer: delta => bank.dispatch(slice.actions.transfer(delta)) }, job);
};
