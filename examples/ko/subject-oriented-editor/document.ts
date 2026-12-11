import Behavon, {
  type Model,
  type ModelInstance,
  type Signal,
  type SnapshotRootId,
} from "behavon";
import {
  EditingSubject,
  type EditingInput,
  type EditingPort,
  type EditingState,
} from "./editing-subject";
import {
  ReadOnlySubject,
  type ReadOnlyInput,
  type ReadOnlyPort,
  type ReadOnlyState,
} from "./readonly-subject";
import {
  VersioningSubject,
  type VersionEntry,
  type VersioningInput,
  type VersioningPort,
  type VersioningState,
} from "./versioning-subject";

export interface DocumentView {
  readonly docId: string;
  readonly content: string;
  readonly savedContent: string;
  readonly dirty: boolean;
  readonly currentVersion: number;
  readonly history: readonly VersionEntry[];
  readonly locked: boolean;
  readonly blockedActions: readonly string[];
}

export interface DocumentPort {
  view: SnapshotRootId<DocumentView>;
  edit: Signal<[content: string]>;
  save: Signal;
  revert: Signal<[version: number]>;
  lock: Signal;
  unlock: Signal;
}

const documentPort = Behavon.createPort<DocumentPort>({
  view: Behavon.SnapshotType(),
  edit: Behavon.SignalType(),
  save: Behavon.SignalType(),
  revert: Behavon.SignalType(),
  lock: Behavon.SignalType(),
  unlock: Behavon.SignalType(),
});

export interface FullDocumentInput {
  readonly editing: ModelInstance<EditingInput, EditingState, EditingPort>;
  readonly versioning: ModelInstance<VersioningInput, VersioningState, VersioningPort>;
  readonly readOnly: ModelInstance<ReadOnlyInput, ReadOnlyState, ReadOnlyPort>;
}

/**
 * Weaving Model 1: FullDocument (Editing + Versioning + ReadOnly).
 * - Correspondence: aligns the three subjects under one `docId` into one unified `DocumentView`.
 * - Merge: connects `editing.saved` -> `versioning.recordSlot` via `useConnect`, so saving
 *   atomically composes both subjects' behaviors without either subject knowing the other.
 * - Override: when `readOnly.locked` is true, `edit`, `save`, and `revert` are intercepted and
 *   delegated to `readOnly.guard` instead of mutating `editing`/`versioning`.
 */
export const FullDocument: Model<FullDocumentInput, DocumentView, DocumentPort> = (input) => {
  const viewId = Behavon.useExport(documentPort, "view");
  const [editingState] = Behavon.useModel(input.editing);
  const [versioningState] = Behavon.useModel(input.versioning);
  const [readOnlyState] = Behavon.useModel(input.readOnly);

  // Merge via Signal -> Slot connection: saving in EditingSubject records a new version in VersioningSubject.
  const editPorts = Behavon.usePort(input.editing);
  const versionPorts = Behavon.usePort(input.versioning);
  Behavon.useConnect(editPorts.saved, versionPorts.recordSlot);

  // Correspondence: synthesize one DocumentView from all three subjects' independent views.
  const view: DocumentView = Behavon.useMemo(
    () => ({
      docId: editingState.docId,
      content: editingState.content,
      savedContent: editingState.savedContent,
      dirty: editingState.dirty,
      currentVersion: versioningState.currentVersion,
      history: versioningState.history,
      locked: readOnlyState.locked,
      blockedActions: readOnlyState.blockedActions,
    }),
    [editingState, versioningState, readOnlyState],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [view, publish]);

  // Override: ReadOnlySubject takes precedence over EditingSubject when locked.
  const edit = Behavon.useCallback(
    (content: string) => {
      input.readOnly.guard("edit", () => {
        input.editing.edit(content);
      });
    },
    [input.editing, input.readOnly],
  );
  Behavon.useSignal(documentPort, "edit", edit);
  Behavon.useExport(documentPort, "edit");

  const save = Behavon.useCallback(() => {
    input.readOnly.guard("save", () => {
      input.editing.save();
    });
  }, [input.editing, input.readOnly]);
  Behavon.useSignal(documentPort, "save", save);
  Behavon.useExport(documentPort, "save");

  // Merge + Override: revert reads target version from VersioningSubject, writes to EditingSubject, and saves.
  const revert = Behavon.useCallback(
    (version: number) => {
      input.readOnly.guard("revert", () => {
        input.versioning.withVersion(version, (target) => {
          input.editing.edit(target.content);
          input.editing.save();
        });
      });
    },
    [input.editing, input.versioning, input.readOnly],
  );
  Behavon.useSignal(documentPort, "revert", revert);
  Behavon.useExport(documentPort, "revert");

  const lock = Behavon.useCallback(() => input.readOnly.lock(), [input.readOnly]);
  Behavon.useSignal(documentPort, "lock", lock);
  Behavon.useExport(documentPort, "lock");

  const unlock = Behavon.useCallback(() => input.readOnly.unlock(), [input.readOnly]);
  Behavon.useSignal(documentPort, "unlock", unlock);
  Behavon.useExport(documentPort, "unlock");

  return view;
};

// =========================================================================
// Alternative Composition 2: DraftDocument (Editing + Versioning, no ReadOnly)
// Reuses the exact same subjects without modifying them.
// =========================================================================
export interface DraftDocumentInput {
  readonly editing: ModelInstance<EditingInput, EditingState, EditingPort>;
  readonly versioning: ModelInstance<VersioningInput, VersioningState, VersioningPort>;
}

export interface DraftDocumentView {
  readonly docId: string;
  readonly content: string;
  readonly savedContent: string;
  readonly dirty: boolean;
  readonly currentVersion: number;
  readonly history: readonly VersionEntry[];
}

export interface DraftDocumentPort {
  view: SnapshotRootId<DraftDocumentView>;
  edit: Signal<[content: string]>;
  save: Signal;
}

const draftPort = Behavon.createPort<DraftDocumentPort>({
  view: Behavon.SnapshotType(),
  edit: Behavon.SignalType(),
  save: Behavon.SignalType(),
});

export const DraftDocument: Model<DraftDocumentInput, DraftDocumentView, DraftDocumentPort> = (input) => {
  const viewId = Behavon.useExport(draftPort, "view");
  const [editingState] = Behavon.useModel(input.editing);
  const [versioningState] = Behavon.useModel(input.versioning);

  const editPorts = Behavon.usePort(input.editing);
  const versionPorts = Behavon.usePort(input.versioning);
  Behavon.useConnect(editPorts.saved, versionPorts.recordSlot);

  const view: DraftDocumentView = Behavon.useMemo(
    () => ({
      docId: editingState.docId,
      content: editingState.content,
      savedContent: editingState.savedContent,
      dirty: editingState.dirty,
      currentVersion: versioningState.currentVersion,
      history: versioningState.history,
    }),
    [editingState, versioningState],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [view, publish]);

  const edit = Behavon.useCallback((content: string) => input.editing.edit(content), [input.editing]);
  Behavon.useSignal(draftPort, "edit", edit);
  Behavon.useExport(draftPort, "edit");

  const save = Behavon.useCallback(() => input.editing.save(), [input.editing]);
  Behavon.useSignal(draftPort, "save", save);
  Behavon.useExport(draftPort, "save");

  return view;
};

// =========================================================================
// Alternative Composition 3: AuditOnEditDocument
// Same three subjects, different Merge rule: every `edit` records a version immediately.
// =========================================================================
export const AuditOnEditDocument: Model<FullDocumentInput, DocumentView, DocumentPort> = (input) => {
  const viewId = Behavon.useExport(documentPort, "view");
  const [editingState] = Behavon.useModel(input.editing);
  const [versioningState] = Behavon.useModel(input.versioning);
  const [readOnlyState] = Behavon.useModel(input.readOnly);

  // Different Merge rule: edit itself merges with versioning.record (instead of save -> record).
  const view: DocumentView = Behavon.useMemo(
    () => ({
      docId: editingState.docId,
      content: editingState.content,
      savedContent: editingState.savedContent,
      dirty: editingState.dirty,
      currentVersion: versioningState.currentVersion,
      history: versioningState.history,
      locked: readOnlyState.locked,
      blockedActions: readOnlyState.blockedActions,
    }),
    [editingState, versioningState, readOnlyState],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [view, publish]);

  const edit = Behavon.useCallback(
    (content: string) => {
      input.readOnly.guard("edit", () => {
        input.editing.edit(content);
        input.versioning.record(content);
      });
    },
    [input.editing, input.versioning, input.readOnly],
  );
  Behavon.useSignal(documentPort, "edit", edit);
  Behavon.useExport(documentPort, "edit");

  const save = Behavon.useCallback(() => {
    input.readOnly.guard("save", () => {
      input.editing.save();
    });
  }, [input.editing, input.readOnly]);
  Behavon.useSignal(documentPort, "save", save);
  Behavon.useExport(documentPort, "save");

  const revert = Behavon.useCallback(
    (version: number) => {
      input.readOnly.guard("revert", () => {
        input.versioning.withVersion(version, (target) => {
          input.editing.edit(target.content);
          input.versioning.record(target.content);
        });
      });
    },
    [input.editing, input.versioning, input.readOnly],
  );
  Behavon.useSignal(documentPort, "revert", revert);
  Behavon.useExport(documentPort, "revert");

  const lock = Behavon.useCallback(() => input.readOnly.lock(), [input.readOnly]);
  Behavon.useSignal(documentPort, "lock", lock);
  Behavon.useExport(documentPort, "lock");

  const unlock = Behavon.useCallback(() => input.readOnly.unlock(), [input.readOnly]);
  Behavon.useSignal(documentPort, "unlock", unlock);
  Behavon.useExport(documentPort, "unlock");

  return view;
};

/** Factory helpers that encapsulate subject lifetimes and dispose in reverse order. */
export function createFullDocument(docId: string, initialContent: string, initialLocked = false) {
  const editing = Behavon.createModel(EditingSubject, { docId, initialContent });
  const versioning = Behavon.createModel(VersioningSubject, { docId, initialContent });
  const readOnly = Behavon.createModel(ReadOnlySubject, { docId, initialLocked });
  const doc = Behavon.createModel(FullDocument, { editing, versioning, readOnly });
  return {
    doc,
    dispose() {
      doc.dispose();
      readOnly.dispose();
      versioning.dispose();
      editing.dispose();
    },
  };
}

export function createDraftDocument(docId: string, initialContent: string) {
  const editing = Behavon.createModel(EditingSubject, { docId, initialContent });
  const versioning = Behavon.createModel(VersioningSubject, { docId, initialContent });
  const doc = Behavon.createModel(DraftDocument, { editing, versioning });
  return {
    doc,
    dispose() {
      doc.dispose();
      versioning.dispose();
      editing.dispose();
    },
  };
}

export function createAuditOnEditDocument(docId: string, initialContent: string) {
  const editing = Behavon.createModel(EditingSubject, { docId, initialContent });
  const versioning = Behavon.createModel(VersioningSubject, { docId, initialContent });
  const readOnly = Behavon.createModel(ReadOnlySubject, { docId, initialLocked: false });
  const doc = Behavon.createModel(AuditOnEditDocument, { editing, versioning, readOnly });
  return {
    doc,
    dispose() {
      doc.dispose();
      readOnly.dispose();
      versioning.dispose();
      editing.dispose();
    },
  };
}
