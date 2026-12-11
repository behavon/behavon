import { useEffect, useState } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import { Deadline, type DeadlinePort } from "behavon/time";

function Observer(input: { timer: TypedModelRef<DeadlinePort>; report: (value: number) => void }) {
  const source = Behavon.usePort(input.timer);
  const receive = Behavon.useCallback(() => {
    input.report(3);
  }, [input]);
  Behavon.useListen(source.expired, receive);
  return undefined;
}

export function DeadlineDemo() {
  const [value, report] = useState(0);
  const [timer, setTimer] = useState<TypedModelRef<DeadlinePort>>();
  useEffect(() => {
    const model = Behavon.createModel(Deadline, {});
    const observer = Behavon.createModel(Observer, { timer: model, report });
    setTimer(model);
    return () => { observer.dispose(); model.dispose(); };
  }, []);
  return <section>
    <p><output>{["대기", "승인 요청", "승인 완료", "기한 만료"][value]}</output></p>
    <button disabled={!timer} onClick={() => { report(1); timer?.armAt(performance.now() + 3000); }}>결제 요청</button>
    <button disabled={!timer || value !== 1} onClick={() => { timer?.cancel(); report(2); }}>승인</button>
  </section>;
}
