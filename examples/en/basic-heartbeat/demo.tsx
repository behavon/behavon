import { useEffect, useState } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import { Heartbeat, type HeartbeatPort } from "behavon/time";

function Observer(input: { timer: TypedModelRef<HeartbeatPort>; report: (value: number) => void }) {
  const source = Behavon.usePort(input.timer);
  const receive = Behavon.useCallback((tick: { sequence: number }) => {
    input.report(tick.sequence);
  }, [input]);
  Behavon.useListen(source.tick, receive);
  return undefined;
}

export function HeartbeatDemo() {
  const [value, report] = useState(0);
  const [second, mirror] = useState(0);
  const [timer, setTimer] = useState<TypedModelRef<HeartbeatPort>>();
  useEffect(() => {
    const model = Behavon.createModel(Heartbeat, { intervalMs: 1000 });
    const observer = Behavon.createModel(Observer, { timer: model, report });
    const other = Behavon.createModel(Observer, { timer: model, report: mirror });
    setTimer(model);
    return () => { observer.dispose(); other.dispose(); model.dispose(); };
  }, []);
  return <section>
    <p><output>{value} / {second}</output></p>
    <button disabled={!timer} onClick={() => { timer?.start(); }}>Start</button>
    <button disabled={!timer} onClick={() => { timer?.stop(); }}>Stop</button>
  </section>;
}
