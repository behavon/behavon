import Behavon, {
  type Model,
  type Signal,
  type Slot,
  type SnapshotId,
  type SnapshotRootId,
} from "behavon";

export interface DocumentSummary {
  readonly revision: number;
}

export interface BasicPortSnapshotPort {
  view: SnapshotRootId<DocumentSummary> & {
    readonly header: SnapshotId<string>;
    readonly body: SnapshotId<string>;
  };
  updateHeader: Signal<[nextHeader: string]>;
  updateBody: Signal<[nextBody: string]>;
  reset: Signal;
  applyPreset: Slot<[header: string, body: string]>;
}

/** Module-level hierarchical snapshot id built with `Behavon.createId({ $: ..., header: ..., body: ... })`. */
export const sharedDocumentSnapshotId = Behavon.createId({
  $: Behavon.SnapshotType<DocumentSummary>(),
  header: Behavon.SnapshotType<string>(),
  body: Behavon.SnapshotType<string>(),
});

const basicPortSnapshotPort = Behavon.createPort<BasicPortSnapshotPort>({
  view: {
    $: Behavon.SnapshotType(),
    header: Behavon.SnapshotType(),
    body: Behavon.SnapshotType(),
  },
  updateHeader: Behavon.SignalType(),
  updateBody: Behavon.SignalType(),
  reset: Behavon.SignalType(),
  applyPreset: Behavon.SlotType(),
});

export interface DocumentSeed {
  readonly header: string;
  readonly body: string;
}

/** Demonstrates `createPort`, `createId`, hierarchical `useSnapshot` publishing, and `getInterface`. */
export const BasicPortSnapshot: Model<DocumentSeed, DocumentSummary, BasicPortSnapshotPort> = (seed) => {
  const viewId = Behavon.useExport(basicPortSnapshotPort, "view");
  const [header, setHeader] = Behavon.useState(seed.header);
  const [body, setBody] = Behavon.useState(seed.body);
  const [revision, setRevision] = Behavon.useState(1);
  const [, publishView] = Behavon.useSnapshot(viewId);
  const [, publishShared] = Behavon.useSnapshot(sharedDocumentSnapshotId);

  Behavon.useEffect(() => {
    publishView({ revision });
    publishShared({ revision });
  }, [publishShared, publishView, revision]);

  Behavon.useEffect(() => {
    publishView(viewId.header, header);
    publishShared(sharedDocumentSnapshotId.header, header);
  }, [header, publishShared, publishView, viewId]);

  Behavon.useEffect(() => {
    publishView(viewId.body, body);
    publishShared(sharedDocumentSnapshotId.body, body);
  }, [body, publishShared, publishView, viewId]);

  const updateHeader = Behavon.useCallback((nextHeader: string) => {
    setHeader(nextHeader);
    setRevision((n) => n + 1);
  }, [setHeader, setRevision]);
  Behavon.useSignal(basicPortSnapshotPort, "updateHeader", updateHeader);
  Behavon.useExport(basicPortSnapshotPort, "updateHeader");

  const updateBody = Behavon.useCallback((nextBody: string) => {
    setBody(nextBody);
    setRevision((n) => n + 1);
  }, [setBody, setRevision]);
  Behavon.useSignal(basicPortSnapshotPort, "updateBody", updateBody);
  Behavon.useExport(basicPortSnapshotPort, "updateBody");

  const reset = Behavon.useCallback(() => {
    setHeader(seed.header);
    setBody(seed.body);
    setRevision(1);
  }, [seed.body, seed.header, setBody, setHeader, setRevision]);
  Behavon.useSignal(basicPortSnapshotPort, "reset", reset);
  Behavon.useExport(basicPortSnapshotPort, "reset");

  const applyPreset = Behavon.useCallback((nextHeader: string, nextBody: string) => {
    setHeader(nextHeader);
    setBody(nextBody);
    setRevision((n) => n + 1);
  }, [setBody, setHeader, setRevision]);
  Behavon.useSlot(basicPortSnapshotPort, "applyPreset", applyPreset);

  return { revision };
};
