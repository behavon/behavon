import { describe, expect, it } from "vitest";
import Behavon, { type SnapshotRootId } from "behavon";
import {
  FullDocument,
  createAuditOnEditDocument,
  createDraftDocument,
  createFullDocument,
} from "./document";
import { EditingSubject } from "./editing-subject";
import { ReadOnlySubject } from "./readonly-subject";
import { VersioningSubject } from "./versioning-subject";

const settle = () => Promise.resolve();

async function readSnapshot<T>(id: SnapshotRootId<T>): Promise<T> {
  await settle();
  const value = Behavon.getSnapshot(id)();
  expect(value).toBeDefined();
  return value!;
}

describe("Subject-Oriented Editor", () => {
  it("FullDocument: composes Correspondence, Merge (save -> version), and Override (read-only lock)", async () => {
    const { doc, dispose } = createFullDocument("doc-1", "v1 text");

    let view = await readSnapshot(doc.view);
    expect(view.docId).toBe("doc-1");
    expect(view.content).toBe("v1 text");
    expect(view.currentVersion).toBe(1);
    expect(view.dirty).toBe(false);
    expect(view.locked).toBe(false);

    // Edit updates EditingSubject without recording a new version yet.
    doc.edit("v2 draft");
    view = await readSnapshot(doc.view);
    expect(view.content).toBe("v2 draft");
    expect(view.dirty).toBe(true);
    expect(view.currentVersion).toBe(1);

    // Merge: save composes EditingSubject.save + VersioningSubject.recordSlot via useConnect.
    doc.save();
    view = await readSnapshot(doc.view);
    expect(view.dirty).toBe(false);
    expect(view.savedContent).toBe("v2 draft");
    expect(view.currentVersion).toBe(2);
    expect(view.history).toEqual([
      { version: 1, content: "v1 text" },
      { version: 2, content: "v2 draft" },
    ]);

    // Override: locking blocks edit, save, and revert, recording blocked attempts in ReadOnlySubject.
    doc.lock();
    view = await readSnapshot(doc.view);
    expect(view.locked).toBe(true);

    doc.edit("blocked change");
    doc.save();
    doc.revert(1);
    view = await readSnapshot(doc.view);
    expect(view.content).toBe("v2 draft");
    expect(view.currentVersion).toBe(2);
    expect(view.blockedActions).toEqual(["edit", "save", "revert"]);

    // Unlocking restores editing and revert (Merge of Versioning + Editing).
    doc.unlock();
    await settle();
    doc.revert(1);
    view = await readSnapshot(doc.view);
    expect(view.content).toBe("v1 text");
    expect(view.currentVersion).toBe(3);

    dispose();
  });

  it("DraftDocument: reuses EditingSubject and VersioningSubject without ReadOnlySubject", async () => {
    const { doc, dispose } = createDraftDocument("doc-2", "hello");

    doc.edit("hello world");
    doc.save();
    const view = await readSnapshot(doc.view);
    expect(view.content).toBe("hello world");
    expect(view.currentVersion).toBe(2);
    expect(view.history).toHaveLength(2);

    dispose();
  });

  it("AuditOnEditDocument: reuses the exact same 3 subjects with a Merge-on-Edit weaving policy", async () => {
    const { doc, dispose } = createAuditOnEditDocument("doc-3", "init");

    // Every edit immediately records a version in VersioningSubject without calling save.
    doc.edit("step 1");
    doc.edit("step 2");
    let view = await readSnapshot(doc.view);
    expect(view.dirty).toBe(true);
    expect(view.currentVersion).toBe(3);
    expect(view.history.map((h) => h.content)).toEqual(["init", "step 1", "step 2"]);

    // Save marks clean without adding a duplicate version.
    doc.save();
    view = await readSnapshot(doc.view);
    expect(view.dirty).toBe(false);
    expect(view.currentVersion).toBe(3);

    // Override still blocks edits when locked.
    doc.lock();
    await settle();
    doc.edit("denied");
    view = await readSnapshot(doc.view);
    expect(view.content).toBe("step 2");
    expect(view.currentVersion).toBe(3);
    expect(view.blockedActions).toEqual(["edit"]);

    dispose();
  });

  it("enforces lock/unlock and revert synchronously within the same turn", async () => {
    const { doc, dispose } = createFullDocument("doc-4", "v1");

    // lock() immediately followed by edit/save/revert in the same turn must block all three.
    doc.lock();
    doc.edit("blocked");
    doc.save();
    doc.revert(999);
    let view = await readSnapshot(doc.view);
    expect(view.locked).toBe(true);
    expect(view.content).toBe("v1");
    expect(view.currentVersion).toBe(1);
    expect(view.blockedActions).toEqual(["edit", "save", "revert"]);

    // unlock() immediately followed by edit/save/revert(2) in the same turn must succeed.
    doc.unlock();
    doc.edit("v2");
    doc.save();
    doc.edit("v3-draft");
    doc.revert(2);
    view = await readSnapshot(doc.view);
    expect(view.locked).toBe(false);
    expect(view.content).toBe("v2");
    expect(view.savedContent).toBe("v2");
    expect(view.currentVersion).toBe(3);
    expect(view.blockedActions).toEqual(["edit", "save", "revert"]);

    // lock(); unlock(); edit() in the same turn must allow the edit.
    doc.lock();
    doc.unlock();
    doc.edit("v4-allowed");
    view = await readSnapshot(doc.view);
    expect(view.locked).toBe(false);
    expect(view.content).toBe("v4-allowed");
    expect(view.blockedActions).toEqual(["edit", "save", "revert"]);

    dispose();
  });

  it("handles initialLocked=true unlock and direct readOnly.lock() in the same turn", async () => {
    const initiallyLocked = createFullDocument("doc-5", "v1", true);
    initiallyLocked.doc.unlock();
    initiallyLocked.doc.edit("unlocked-v2");
    let view = await readSnapshot(initiallyLocked.doc.view);
    expect(view.locked).toBe(false);
    expect(view.content).toBe("unlocked-v2");
    expect(view.blockedActions).toEqual([]);
    initiallyLocked.dispose();

    const editing = Behavon.createModel(EditingSubject, { docId: "doc-6", initialContent: "v1" });
    const versioning = Behavon.createModel(VersioningSubject, { docId: "doc-6", initialContent: "v1" });
    const readOnly = Behavon.createModel(ReadOnlySubject, { docId: "doc-6", initialLocked: false });
    const doc = Behavon.createModel(FullDocument, { editing, versioning, readOnly });

    readOnly.lock();
    doc.edit("blocked-direct");
    view = await readSnapshot(doc.view);
    expect(view.locked).toBe(true);
    expect(view.content).toBe("v1");
    expect(view.blockedActions).toEqual(["edit"]);

    doc.dispose();
    readOnly.dispose();
    versioning.dispose();
    editing.dispose();
  });

  it("AuditOnEditDocument enforces same-turn lock() and revert()", async () => {
    const { doc, dispose } = createAuditOnEditDocument("doc-7", "v1");

    doc.edit("v2");
    doc.edit("v3");
    doc.revert(2);
    doc.lock();
    doc.edit("blocked");
    const view = await readSnapshot(doc.view);
    expect(view.content).toBe("v2");
    expect(view.currentVersion).toBe(4);
    expect(view.locked).toBe(true);
    expect(view.blockedActions).toEqual(["edit"]);

    dispose();
  });
});
