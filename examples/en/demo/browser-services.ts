import type { Connection, DatabaseDriver, Row } from "../db-session/db-session";
import { FakeWebSocket } from "../chat/fake-web-socket";
import type { PriceSource } from "../quote-request/supplier";
import type { SearchApi } from "../search/search";
import type { UploadApi } from "../upload-queue/upload-queue";

/** Resolves after `ms`, or rejects with the signal's reason when it aborts first. */
function after<Value>(ms: number, signal: AbortSignal | undefined, produce: () => Value): Promise<Value> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      try {
        resolve(produce());
      } catch (reason) {
        reject(reason);
      }
    }, ms);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
  });
}

const fruits = ["apple", "pear", "grape", "peach", "plum", "watermelon", "melon", "strawberry", "blueberry", "banana"];

/** Answers after 300ms. Searching for "slow" takes 2 seconds, so a newer search cancels it. */
export const searchApi: SearchApi = {
  search: (query, signal) =>
    after(query.includes("slow") ? 2_000 : 300, signal, () => fruits.filter((fruit) => fruit.includes(query))),
};

/** Each upload takes a second. A name containing "fail" fails. */
export const uploadApi: UploadApi = {
  upload: (name, signal) =>
    after(1_000, signal, () => {
      if (name.includes("fail")) throw new Error("The server refused it");
    }),
};

const orders: readonly Row[] = [
  { id: 1, customer: "Kim", total: 12_000 },
  { id: 2, customer: "Lee", total: 48_000 },
  { id: 3, customer: "Park", total: 7_500 },
  { id: 4, customer: "Choi", total: 91_000 },
];

/** Connects in 500ms. A query takes 2 seconds, so there is time to cancel it. */
export const databaseDriver: DatabaseDriver = {
  connect: (_url, signal) =>
    after(500, signal, (): Connection => ({
      query: (_sql, params, querySignal) =>
        after(2_000, querySignal, () =>
          orders.filter((row) => Number(row.total) >= Number(params[0])).toSorted((a, b) => Number(b.total) - Number(a.total))),
      close: () => after(200, undefined, () => undefined),
      destroy: () => undefined,
    })),
};

/** A supplier that answers after `delay` with `base` per unit, or cannot supply items containing `missing`. */
export function priceSource(delay: number, base: number, missing: string): PriceSource {
  return (item, quantity) => after(delay, undefined, () => (item.includes(missing) ? undefined : base - Math.min(quantity, 50)));
}

/** In-memory WebSocket simulator for the browser demo: accepts after 100ms, echoes sent messages, and drops on "/drop". */
export function createDemoChatSocketFactory(): {
  readonly createSocket: (url: string) => WebSocket;
  dropLatest(): void;
} {
  let latest: FakeWebSocket | undefined;
  return {
    createSocket(url: string): WebSocket {
      const socket = new FakeWebSocket(url);
      latest = socket;
      const origSend = socket.send.bind(socket);
      socket.send = (data: string) => {
        origSend(data);
        queueMicrotask(() => {
          if (socket.readyState !== socket.OPEN) return;
          socket.push(data);
          try {
            const parsed = JSON.parse(data) as { text?: string };
            if (parsed.text?.trim() === "/drop") socket.drop(1006);
          } catch {
            // ignore
          }
        });
      };
      setTimeout(() => {
        if (socket.readyState === socket.CONNECTING) {
          socket.accept();
          socket.push(JSON.stringify({ from: "Room", text: "Connected to the room (send '/drop' to simulate a server drop)" }));
        }
      }, 100);
      return socket as unknown as WebSocket;
    },
    dropLatest() {
      latest?.drop(1006);
    },
  };
}
