import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { DocumentPort } from "./document";

export function DocumentEditorPanel({ doc }: {
  readonly doc: TypedModelRef<DocumentPort>;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(doc.view), Behavon.getSnapshot(doc.view));
  if (view === undefined) return null;

  return (
    <section>
      <p>
        Document: <strong>{view.docId}</strong> / Version: <output data-version>v{view.currentVersion}</output> /
        Status: <span data-lock>{view.locked ? "Read-only" : view.dirty ? "Editing" : "Saved"}</span>
      </p>
      <p>
        Content: <code data-content>{view.content}</code>
      </p>
      <fieldset>
        <legend>Edit / Lock</legend>
        <button type="button" onClick={() => doc.edit(`${view.content}!`)}>
          Append text
        </button>
        <button type="button" onClick={() => doc.save()}>
          Save
        </button>
        <button type="button" onClick={() => (view.locked ? doc.unlock() : doc.lock())}>
          {view.locked ? "Unlock" : "Lock read-only"}
        </button>
      </fieldset>
      <h3>Version history</h3>
      <ul data-history>
        {view.history.map((entry) => (
          <li key={entry.version}>
            v{entry.version}: {entry.content}{" "}
            <button type="button" onClick={() => doc.revert(entry.version)}>
              Restore v{entry.version}
            </button>
          </li>
        ))}
      </ul>
      {view.blockedActions.length > 0 ? (
        <p data-blocked>Blocked attempts: {view.blockedActions.join(", ")}</p>
      ) : null}
    </section>
  );
}
