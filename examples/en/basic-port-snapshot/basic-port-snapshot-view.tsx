import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicPortSnapshotPort } from "./basic-port-snapshot";

export function HeaderReader({ model }: { readonly model: TypedModelRef<BasicPortSnapshotPort> }) {
  const header = useSyncExternalStore(
    Behavon.subscribe(model.view.header),
    Behavon.getSnapshot(model.view.header),
  );
  return <p data-header>Header: {header ?? ""}</p>;
}

export function BodyReader({ model }: { readonly model: TypedModelRef<BasicPortSnapshotPort> }) {
  const body = useSyncExternalStore(
    Behavon.subscribe(model.view.body),
    Behavon.getSnapshot(model.view.body),
  );
  return <p data-body>Body: {body ?? ""}</p>;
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
      <output aria-label="Revision" data-revision>{rootView.revision}</output>
      <HeaderReader model={model} />
      <BodyReader model={model} />
      <p data-endpoints>Endpoints: {endpointsSummary}</p>
      <button type="button" onClick={() => model.updateHeader("Updated Header")}>Update header only</button>
      <button type="button" onClick={() => model.updateBody("Updated Body")}>Update body only</button>
      <button type="button" onClick={() => model.reset()}>Reset</button>
    </section>
  );
}
