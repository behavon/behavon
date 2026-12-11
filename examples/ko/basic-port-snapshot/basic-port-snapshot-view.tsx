import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicPortSnapshotPort } from "./basic-port-snapshot";

export function HeaderReader({ model }: { readonly model: TypedModelRef<BasicPortSnapshotPort> }) {
  const header = useSyncExternalStore(
    Behavon.subscribe(model.view.header),
    Behavon.getSnapshot(model.view.header),
  );
  return <p data-header>제목: {header ?? ""}</p>;
}

export function BodyReader({ model }: { readonly model: TypedModelRef<BasicPortSnapshotPort> }) {
  const body = useSyncExternalStore(
    Behavon.subscribe(model.view.body),
    Behavon.getSnapshot(model.view.body),
  );
  return <p data-body>본문: {body ?? ""}</p>;
}

export function BasicPortSnapshotScreen({
  model,
}: {
  readonly model: TypedModelRef<BasicPortSnapshotPort>;
}) {
  const rootView = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (rootView === undefined) return null;
  const descriptor = Behavon.getInterface(model);
  const endpointsSummary = descriptor.endpoints
    .map((endpoint) => `${endpoint.name}(S:${endpoint.signalRegistrations}/L:${endpoint.slotRegistrations})`)
    .join(", ");

  return (
    <section>
      <output aria-label="리비전" data-revision>{rootView.revision}</output>
      <HeaderReader model={model} />
      <BodyReader model={model} />
      <p data-endpoints>엔드포인트: {endpointsSummary}</p>
      <button type="button" onClick={() => model.updateHeader("새 제목")}>제목만 변경</button>
      <button type="button" onClick={() => model.updateBody("새 본문")}>본문만 변경</button>
      <button type="button" onClick={() => model.reset()}>초기화</button>
    </section>
  );
}
