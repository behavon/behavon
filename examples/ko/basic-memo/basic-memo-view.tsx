import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicMemoPort } from "./basic-memo";

export function BasicMemoScreen({ model }: { readonly model: TypedModelRef<BasicMemoPort> }) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  return (
    <section>
      <output aria-label="목록 재계산 횟수" data-revisions>{view.listRevisions}</output>
      <p data-note-count>메모 클릭 수: {view.noteCount}</p>
      <p data-query>검색어: {view.query || "전체"}</p>
      <ul aria-label="필터 결과">
        {view.matches.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <button type="button" onClick={() => model.setQuery("ap")}>'ap'로 필터</button>
      <button type="button" onClick={() => model.setQuery("be")}>'be'로 필터</button>
      <button type="button" onClick={() => model.bumpNote()}>무관한 상태 변경</button>
      <button type="button" onClick={() => model.reset()}>초기화</button>
    </section>
  );
}
