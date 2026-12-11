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
        문서: <strong>{view.docId}</strong> / 버전: <output data-version>v{view.currentVersion}</output> /
        상태: <span data-lock>{view.locked ? "읽기 전용" : view.dirty ? "편집 중" : "저장됨"}</span>
      </p>
      <p>
        본문: <code data-content>{view.content}</code>
      </p>
      <fieldset>
        <legend>편집 / 잠금</legend>
        <button type="button" onClick={() => doc.edit(`${view.content}!`)}>
          내용 추가
        </button>
        <button type="button" onClick={() => doc.save()}>
          저장
        </button>
        <button type="button" onClick={() => (view.locked ? doc.unlock() : doc.lock())}>
          {view.locked ? "잠금 해제" : "읽기 전용 잠금"}
        </button>
      </fieldset>
      <h3>버전 이력</h3>
      <ul data-history>
        {view.history.map((entry) => (
          <li key={entry.version}>
            v{entry.version}: {entry.content}{" "}
            <button type="button" onClick={() => doc.revert(entry.version)}>
              v{entry.version} 복원
            </button>
          </li>
        ))}
      </ul>
      {view.blockedActions.length > 0 ? (
        <p data-blocked>차단된 시도: {view.blockedActions.join(", ")}</p>
      ) : null}
    </section>
  );
}
