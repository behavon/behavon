import Behavon, {
  type Model,
  type Signal,
  type SnapshotRootId,
} from "behavon";

export interface EditingInput {
  readonly docId: string;
  readonly initialContent: string;
}

export interface EditingState {
  readonly docId: string;
  readonly content: string;
  readonly savedContent: string;
  readonly dirty: boolean;
  readonly saveCount: number;
}

export interface EditingPort {
  view: SnapshotRootId<EditingState>;
  edit: Signal<[content: string]>;
  save: Signal;
  saved: Signal<[content: string]>;
}

export const editingPort = Behavon.createPort<EditingPort>({
  view: Behavon.SnapshotType(),
  edit: Behavon.SignalType(),
  save: Behavon.SignalType(),
  saved: Behavon.SignalType(),
});

/**
 * Subject 1: Editing concern only.
 * Knows nothing about versioning or read-only restrictions.
 */
export const EditingSubject: Model<EditingInput, EditingState, EditingPort> = (input) => {
  const viewId = Behavon.useExport(editingPort, "view");
  const [content, setContent] = Behavon.useState(input.initialContent);
  const [savedContent, setSavedContent] = Behavon.useState(input.initialContent);
  const [saveCount, setSaveCount] = Behavon.useState(0);
  const contentRef = Behavon.useMutable(input.initialContent);

  const state: EditingState = Behavon.useMemo(
    () => ({
      docId: input.docId,
      content,
      savedContent,
      dirty: content !== savedContent,
      saveCount,
    }),
    [input.docId, content, savedContent, saveCount],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(state);
  }, [state, publish]);

  const savedBody = Behavon.useCallback((_savedText: string) => undefined, []);
  const saved = Behavon.useSignal(editingPort, "saved", savedBody);
  Behavon.useExport(editingPort, "saved");

  const edit = Behavon.useCallback(
    (nextContent: string) => {
      contentRef.set(nextContent);
      setContent(nextContent);
    },
    [contentRef, setContent],
  );
  Behavon.useSignal(editingPort, "edit", edit);
  Behavon.useExport(editingPort, "edit");

  const save = Behavon.useCallback(() => {
    const current = contentRef.get();
    setSavedContent(current);
    setSaveCount((n) => n + 1);
    saved(current);
  }, [contentRef, setSavedContent, setSaveCount, saved]);
  Behavon.useSignal(editingPort, "save", save);
  Behavon.useExport(editingPort, "save");

  return state;
};
