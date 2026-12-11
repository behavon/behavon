import { describe, expect, it } from "vitest";
import Behavon, { type SnapshotRootId } from "behavon";
import {
  EditingSubject,
  FullDocument,
  ReadOnlySubject,
  VersioningSubject,
  createAuditOnEditDocument,
  createDraftDocument,
  createFullDocument,
} from "./document";

const settle = () => Promise.resolve();

async function readSnapshot<T>(id: SnapshotRootId<T>): Promise<T> {
  await settle();
  const value = Behavon.getSnapshot(id)();
  expect(value).toBeDefined();
  return value!;
}

describe("Subject-Oriented Editor (en)", () => {
  it("FullDocument: composes Correspondence, Merge (save -> version), and Override (read-only lock)", async () => {
    const { doc, dispose } = createFullDocument("doc-1", "v1 text");

    let view = await readSnapshot(doc.view);
    expect(view.docId).toBe("doc-1");
    expect(view.content).toBe("v1 text");
    expect(view.currentVersion).toBe(1);
    expect(view.dirty).toBe(false);
    expect(view.locked).toBe(false);

    doc.edit("v2 draft");
    view = await readSnapshot(doc.view);
    expect(view.content).toBe("v2 draft");
    expect(view.dirty).toBe(true);
    expect(view.currentVersion).toBe(1);

    doc.save();
    view = await readSnapshot(doc.view);
    expect(view.dirty).toBe(false);
    expect(view.savedContent).toBe("v2 draft");
    expect(view.currentVersion).toBe(2);

    doc.lock();
    doc.edit("blocked change");
    doc.save();
    doc.revert(1);
    view = await readSnapshot(doc.view);
    expect(view.locked).toBe(true);
    expect(view.content).toBe("v2 draft");
    expect(view.blockedActions).toEqual(["edit", "save", "revert"]);

    doc.unlock();
    doc.revert(1);
    view = await readSnapshot(doc.view);
    expect(view.content).toBe("v1 text");
    expect(view.currentVersion).toBe(3);

    dispose();
  });

  it("DraftDocument and AuditOnEditDocument reuse subjects with different weaving policies", async () => {
    const draft = createDraftDocument("doc-2", "hello");
    draft.doc.edit("hello world");
    draft.doc.save();
    expect((await readSnapshot(draft.doc.view)).currentVersion).toBe(2);
    draft.dispose();

    const audited = createAuditOnEditDocument("doc-3", "init");
    audited.doc.edit("step 1");
    audited.doc.edit("step 2");
    let view = await readSnapshot(audited.doc.view);
    expect(view.currentVersion).toBe(3);
    expect(view.history.map((h) => h.content)).toEqual(["init", "step 1", "step 2"]);

    audited.doc.lock();
    audited.doc.edit("denied");
    view = await readSnapshot(audited.doc.view);
    expect(view.content).toBe("step 2");
    expect(view.blockedActions).toEqual(["edit"]);
    audited.dispose();

    const editing = Behavon.createModel(EditingSubject, { docId: "doc-4", initialContent: "v1" });
    const versioning = Behavon.createModel(VersioningSubject, { docId: "doc-4", initialContent: "v1" });
    const readOnly = Behavon.createModel(ReadOnlySubject, { docId: "doc-4", initialLocked: false });
    const doc = Behavon.createModel(FullDocument, { editing, versioning, readOnly });
    readOnly.lock();
    doc.edit("blocked-direct");
    expect((await readSnapshot(doc.view)).blockedActions).toEqual(["edit"]);
    doc.dispose();
    readOnly.dispose();
    versioning.dispose();
    editing.dispose();
  });
});
