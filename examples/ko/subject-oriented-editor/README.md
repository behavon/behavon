# 주체 지향(SOP) 문서 편집기 합성

Subject-Oriented Programming(SOP)의 관심사 분리와 합성(Correspondence, Merge, Override)을 Behavon의 부모 Weaving Model로 구현한 문서 편집기 예제입니다. 서로를 모르는 Subject 세 개를 고치지 않고, Weaving Model마다 다르게 합성합니다.

## 문제와 설계 선택

편집·버전·잠금을 서로 직접 연결하면 저장 정책을 바꿀 때 각 기능까지 수정하기 쉽습니다. 독립 Subject 세 개를 부모 Weaving Model에서 합성해 저장 시 기록과 잠금 차단을 정합니다. 세 Subject를 고치지 않고 Weaving Model의 DocumentPort에서 정책을 합성합니다. saved→record 연결로 Hello"

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `subject-oriented-editor` · **분류**: Showcase · 테마별 응용 · **주제**: 편집기와 역할 합성
- **언제 보는가**: 편집·버전·잠금을 직접 결합하지 않고, 독립 Subject를 합성하는 DocumentPort에서 저장 시 버전 기록과 잠금 차단 정책을 정할 때
- **테마 키워드**: `#아키텍처·합성·벤치마크` `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적** — 서로를 모르는 편집·버전·읽기전용 Subject 세 개를 부모 Weaving Model이 Correspondence·Merge·Override로 합성합니다.
2. **사용 기능** — `useModel`, `usePort`, `useConnect`, `useSignal`, `useSlot`, `useSnapshot`
3. **선행 지식** — [기초: 하위 Model 관찰과 입력 전달 (useModel)](../basic-model-hierarchy/), [기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules)](../basic-connect/), [격자 변경 이벤트 배선](../grid-events/)
4. **실행과 관찰** — '내용 추가'를 누른 뒤 '저장'을 누르면 저장 Signal이 버전 기록 Slot과 병합되어 v2가 기록됩니다. '읽기 전용 잠금'을 누른 뒤 '내용 추가'를 누르면 Override 규칙이 편집을 막고 차단된 시도에 edit을 남깁니다. '잠금 해제'를 누르고 'v1 복원'을 누르면 처음 본문으로 돌아가고 새 버전이 기록됩니다.
5. **직접 해보기** — 과제: 데모의 `createFullDocument`(저장 시 버전 기록)를 `createAuditOnEditDocument`(편집마다 버전 기록)로 바꾸어 Subject 수정 없이 Merge 정책만 달라지는 것을 확인해 보세요.
6. **관련 예제** — [역할 지향(ROP) 동적 계좌 컨텍스트](../role-oriented-bank/), [MVP · MVVM · MVA 뷰 아키텍처 대조](../mv-patterns/), [도서관 대출·반납·예약과 실행 취소](../library-circulation/)

## 보여 주는 기능

- **독립 Subject들** (서로를 전혀 알지 못함)
  - `EditingSubject`: 본문 편집, 저장, dirty 상태. 저장하면 `saved` Signal을 내보냅니다.
  - `VersioningSubject`: 버전 번호와 변경 이력 기록. `record` Signal과 `recordSlot` Slot으로 버전을 하나 더합니다.
  - `ReadOnlySubject`: 읽기 전용 잠금 상태와 차단 시도 기록.
- **Weaving Model들** (동일 Subject들을 수정 없이 다르게 합성)
  - `FullDocument`: 세 Subject의 상태를 `DocumentView` 하나로 대응(Correspondence)합니다. `useConnect(editing.saved, versioning.recordSlot)`로 저장 시 버전 기록을 병합(Merge)하고, `readOnly.guard`로 잠금 시 `edit`/`save`/`revert`를 차단(Override)해 기록합니다.
  - `DraftDocument`: `ReadOnlySubject` 없이 `EditingSubject`와 `VersioningSubject`만 합성합니다.
  - `AuditOnEditDocument`: 같은 세 Subject를 사용하되, 저장 시가 아니라 매 `edit`마다 버전을 기록하는 다른 Merge 정책을 적용합니다.
- Subject 생명주기를 감싸는 팩토리 `createFullDocument`, `createDraftDocument`, `createAuditOnEditDocument`. 돌려준 `dispose()`는 Weaving Model과 Subject들을 만든 순서의 반대로 dispose합니다.

## Behavon API 경계

Behavon은 암묵적 메서드 인터셉션이나 클래스 레벨의 대칭적 필드 자동 병합을 제공하지 않습니다. 따라서 Weaving Model이 Subject 인스턴스를 캡슐화하고 자신의 `Port`를 통해서만 노출해야 Override 규칙이 우회되지 않습니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '주체 지향(SOP) 문서 편집기 합성' 사례를 열고 다음을 해 봅니다.

1. '내용 추가' 뒤 '저장'을 누르면 본문 Hello!, 버전 v2가 됩니다. 저장 Signal이 버전 기록 Slot으로 연결됩니다.
2. '읽기 전용 잠금' 뒤 '내용 추가'를 누르면 본문 Hello!, 버전 v2가 유지되고 차단된 시도에 edit이 남습니다.
3. '잠금 해제' 뒤 'v1 복원'을 누르면 본문 Hello로 돌아가고 이전 버전을 보존하며 복원한 본문을 v3로 기록합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [editing-subject.ts](./editing-subject.ts) | `EditingSubject` Model과 `EditingPort`(`view`, `edit`, `save`, `saved`) |
| [versioning-subject.ts](./versioning-subject.ts) | `VersioningSubject` Model과 `VersioningPort`(`view`, `record`, `recordSlot`, `withVersion`), `VersionEntry` 타입 |
| [readonly-subject.ts](./readonly-subject.ts) | `ReadOnlySubject` Model과 `ReadOnlyPort`(`view`, `lock`, `unlock`, `recordBlocked`, `guard`) |
| [document.ts](./document.ts) | Weaving Model `FullDocument`, `DraftDocument`, `AuditOnEditDocument`, `DocumentPort`(`view`, `edit`, `save`, `revert`, `lock`, `unlock`)와 세 팩토리 |
| [document-view.tsx](./document-view.tsx) | `DocumentEditorPanel` React 컴포넌트. `DocumentPort`를 받아 본문, 버전, 잠금 상태, 버전 이력과 복원 버튼, 차단된 시도를 보여 줍니다. |
| [document.test.ts](./document.test.ts) | `FullDocument`의 대응·저장 시 버전 기록·잠금 차단과 잠금 해제 뒤 복원, `DraftDocument`의 저장 시 버전 기록, `AuditOnEditDocument`의 편집마다 버전 기록과 저장 시 중복 없음, 잠금 차단을 확인합니다. |
| [document-view.test.tsx](./document-view.test.tsx) | 화면에서 내용 추가와 저장으로 `v2`가 되고, 잠근 뒤 내용 추가가 차단되는 흐름을 확인합니다. |

## 주의

- `revert(버전)`에 없는 버전을 주면 아무 일도 하지 않고 기록도 남기지 않습니다.
- `AuditOnEditDocument`의 `revert`는 버전을 기록하지만 저장하지 않으므로 문서가 dirty로 남습니다. `FullDocument`의 `revert`는 편집 뒤 저장합니다.
- `DocumentEditorPanel`은 `DocumentPort`가 필요해서 `FullDocument`와 `AuditOnEditDocument`에만 쓸 수 있습니다. `DraftDocument`에는 `lock`과 `revert`가 없습니다.

## 사용

```tsx
const { doc, dispose } = createFullDocument("doc-1", "v1 text")
root.render(<DocumentEditorPanel doc={doc} />)
doc.edit("v2 draft")
doc.save() // 버전 2가 기록됩니다
// 화면을 내린 뒤
dispose()
```
