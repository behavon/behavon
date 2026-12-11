# 기초: Port 공개와 부분 Snapshot (createPort · useSnapshot)

`createPort`와 `createId`로 루트(`$`) 및 하위(`header`, `body`) snapshot 채널과 Signal·Slot을 선언하고, 하위 채널별로 독립 구독하며 `getInterface`로 등록된 엔드포인트를 확인합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-port-snapshot` · **분류**: Basic · 기능별 기초 · **주제**: 외부 인터페이스
- **언제 보는가**: Model의 공개 인터페이스를 선언하고 바뀐 하위 영역의 React 컴포넌트만 골라 다시 그리고 싶을 때
- **테마 키워드**: `#React 화면 연결`
<!-- catalog-meta:end -->

1. **목적** — 하나의 `SnapshotRootId` 아래에 `header`와 `body` 하위 `SnapshotId`를 두고 필요한 영역만 따로 발행·구독하는 방법과, `getInterface(model)`이 Signal·Slot 등록 정보를 돌려주는 방식을 확인합니다.
2. **사용 기능** — [`createPort`](../../../docs/ko/api/createPort.md)(`SignalType`, `SlotType`, `SnapshotType`), [`createId`](../../../docs/ko/api/createId.md), [`useExport`](../../../docs/ko/api/useExport.md), [`useSnapshot`](../../../docs/ko/api/useSnapshot.md), [`subscribe` / `getSnapshot`](../../../docs/ko/api/subscribe.md), [`getInterface`](../../../docs/ko/api/getInterface.md).
3. **선행 지식** — [`basic-state`](../basic-state/)의 기본 상태 변경을 먼저 본 뒤 외부 공개 인터페이스를 살펴봅니다.
4. **실행과 관찰** — `HeaderReader`는 `model.view.header`만, `BodyReader`는 `model.view.body`만 구독합니다. **제목만 변경**을 누르면 `header` 구독자만 알림을 받고 `body` 구독자는 호출되지 않습니다. 화면 하단에는 `getInterface(model).endpoints`로 읽은 Signal 3개와 Slot 1개(`applyPreset`)의 등록 수가 표시됩니다.
5. **직접 해보기** — `basicPortSnapshotPort`에 새 하위 항목 `footer: Behavon.SnapshotType()`을 추가하고 `publishView(viewId.footer, ...)`로 발행해 `HeaderReader`·`BodyReader`에 영향 없이 구독되는지 확인합니다.
6. **관련 예제** — 단일 snapshot을 쓰는 통합 사례 [`counter`](../counter/)와 여러 Model의 Signal·Slot을 연결하는 [`team-board`](../team-board/), [`grid-events`](../grid-events/)로 이어집니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: Port 공개와 부분 Snapshot (createPort · useSnapshot)' 사례를 열고 다음을 해 봅니다.

1. '제목만 변경'을 눌러 제목 영역만 다시 그려지고 본문 영역은 유지되는지 확인합니다.
2. '본문만 변경'을 눌러 본문 영역만 갱신되는지 확인합니다.
3. 화면에 표시된 getInterface 엔드포인트 목록에서 공개 Signal 등록 수를 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-port-snapshot.ts](./basic-port-snapshot.ts) | `BasicPortSnapshot` Model, `BasicPortSnapshotPort`, `sharedDocumentSnapshotId`. |
| [basic-port-snapshot-view.tsx](./basic-port-snapshot-view.tsx) | `HeaderReader`, `BodyReader`, `BasicPortSnapshotScreen`과 `getInterface` 요약 출력. |
| [basic-port-snapshot.test.ts](./basic-port-snapshot.test.ts) | 하위 snapshot별 독립 구독 알림과 `getInterface(model).endpoints` 반환값을 검증합니다. |
| [basic-port-snapshot-view.test.tsx](./basic-port-snapshot-view.test.tsx) | 제목·본문 개별 변경과 엔드포인트 요약을 화면에서 검증합니다. |

## 사용

```tsx
const model = Behavon.createModel(BasicPortSnapshot, { header: "초기 제목", body: "초기 본문" })
root.render(<BasicPortSnapshotScreen model={model} />)
// 화면을 내린 뒤
model.dispose()
```
