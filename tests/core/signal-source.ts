import Behavon, { type Model, type Signal } from "behavon";

export type Events = { send: Signal<readonly [number]> };
const port = Behavon.createPort<Events>({ send: Behavon.SignalType() });
export const Source: Model<undefined, undefined, Events> = () => {
  const noop = Behavon.useCallback(() => {}, []);
  Behavon.useSignal(port, "send", noop);
  Behavon.useExport(port, "send");
  return undefined;
};
