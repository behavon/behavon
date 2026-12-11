import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Provider, useSelector } from "react-redux";
import { cardSlice, fastStore, reduxPanels } from "./rtk-impl";
import { zustandPanels } from "./zustand-impl";
import { behavonPanels } from "./behavon-impl";
import { target, type Driver, type Workload } from "./types";

interface Props {
  subscribe: (listener: () => void) => () => void;
  get: () => number;
  rendered: () => void;
}

function Card({ subscribe, get, rendered }: Props) {
  const value = useSyncExternalStore(subscribe, get);
  rendered();
  return <span>{value}</span>;
}

function ReduxCard({ index, rendered }: { index: number; rendered: () => void }) {
  const value = useSelector((state: number[]) => state[index] ?? 0);
  rendered();
  return <span>{value}</span>;
}

export function mountCards({ size, variant, operations, metrics }: Workload): Driver {
  const host = document.createElement("div");
  host.hidden = true;
  document.body.append(host);
  const root = createRoot(host);
  let active = -1;
  let pending = 0;
  const observe = (index: number) => () => {
    if (active < 0) return;
    metrics.renders++;
    if (variant === "B" ? !((1 << index) & pending) || index >= 8 : index !== active) metrics.unrelated++;
    if (index < 8) pending &= ~(1 << index);
  };
  let update: (index: number, value: number) => void;
  let cleanup = () => {};
  if (metrics.library === "Redux Toolkit" && variant === "C") {
    const slice = cardSlice(Math.min(8, size));
    const store = fastStore(slice.reducer);
    flushSync(() => root.render(<Provider store={store}>
      {Array.from({ length: size }, (_, i) => <ReduxCard key={i} index={i} rendered={observe(i)} />)}
    </Provider>));
    update = (index, value) => store.dispatch(slice.actions.set({ index, value }));
  } else {
    const make = metrics.library === "Behavon" ? behavonPanels
      : metrics.library === "Zustand" ? zustandPanels : reduxPanels;
    const panels = make(size, variant === "C");
    flushSync(() => root.render(Array.from({ length: size }, (_, i) =>
      <Card key={i} subscribe={fn => panels.subscribe(i, fn)} get={() => panels.get(i)} rendered={observe(i)} />)));
    update = panels.set;
    cleanup = () => panels.dispose?.();
  }
  // The B workload commits up to four different cards together.
  const batch = variant === "B" ? Math.min(4, size) : 1;
  return {
    step(i) {
      if (i % batch && i !== operations) return;
      if (pending) metrics.wrong++;
      flushSync(() => {
        for (let j = i - ((i - 1) % batch); j <= i; j++) {
          active = target(j, size);
          pending |= 1 << active;
          update(active, j);
        }
      });
      if (pending) metrics.wrong++;
    },
    read() {
      const width = Math.min(size, 8);
      const cards = host.querySelectorAll("span");
      if (cards.length !== size) return NaN;
      for (let index = 0; index < size; index++) {
        const expected = index >= width || index >= operations ? 0
          : index + 1 + Math.floor((operations - index - 1) / width) * width;
        if (cards[index].textContent !== String(expected)) return NaN;
      }
      return Number(cards[(operations - 1) % width].textContent);
    },
    dispose() { flushSync(() => root.unmount()); host.remove(); cleanup(); },
  };
}
