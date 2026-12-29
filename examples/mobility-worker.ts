import { type Factory, type Request } from "./mobility-analytics";
import { createJs } from "./mobility-data";
import { createWorkerSession } from "./mobility-session";

const create: Factory = async backend => {
  if (backend === "webgpu") return (await import("./mobility-gpu")).createGpu();
  if (backend === "wasm") return (await import("./mobility-wasm")).createWasm();
  return createJs();
};
const session = createWorkerSession(create, message => self.postMessage(message));
self.onmessage = (event: MessageEvent<Request | { op: "reset" }>) => {
  if (event.data.op === "reset") session.reset();
  else void session.receive(event.data);
};
