# 기초: 최신 비동기 요청만 유지 (useFuture · latest)

새 요청이 들어오면 진행 중이던 이전 실행을 취소하고 가장 마지막 요청의 결과만 남깁니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-future-latest` · **분류**: Basic · 기능별 기초 · **주제**: 비동기 동시성
- **언제 보는가**: 새 비동기 요청이 시작되면 이전 요청을 자동 취소하고 뒤늦게 도착한 낡은 응답·오류를 버려야 할 때
- **테마 키워드**: `#비동기·네트워크·자원`
<!-- catalog-meta:end -->

1. **목적** — `concurrency: "latest"`에서 요청 순서와 완료 순서가 엇갈릴 때 최종 표시 결과, `signal.aborted` 취소 상태, 취소된 실행의 지연 오류(`late-rejection`)가 각각 어떻게 분리되는지 확인합니다.
2. **사용 기능** — [`useFuture`](../../../docs/ko/api/useFuture.md)(`concurrency: "latest"`, `snapshot()`, `start()`, `abort()`, `pending`/`fulfilled`/`rejected`), `FutureCancellationError`(`"superseded"` / `"explicit"`), `Behavon.futureDiagnostics.subscribe`.
3. **선행 지식** — [`useState`](../../../docs/ko/api/useState.md)와 [`createPort`](../../../docs/ko/api/createPort.md) 기본 흐름을 알고 있으면 더 쉽게 읽히며, 다른 예제를 먼저 실행하지 않아도 바로 시작할 수 있습니다.
4. **실행과 관찰** — `A 요청` → `B 요청` → `B 완료` → `A 완료` 순서로 누르면 A의 `signal.aborted`는 `true (superseded)`가 되고, A가 뒤늦게 완료되어도 화면 결과는 `fulfilled (B#2)`로 유지됩니다. 이어서 `취소된 실행 지연 오류 발생 (late-rejection)`을 누르면 화면 상태는 바뀌지 않고 `futureDiagnostics`에만 지연 오류가 기록됩니다.
5. **직접 해보기** — [basic-future-latest.ts](./basic-future-latest.ts)의 `{ concurrency: "latest" }`를 `{ concurrency: "serial" }`로 바꾸면 `A 요청` 뒤 `B 요청`을 눌러도 A가 취소되지 않고 A가 완료된 뒤에야 B가 시작됩니다.
6. **관련 예제** — 직렬 대기열은 [`basic-future-serial`](../basic-future-serial/README.md)에서 비교하고, 검색창 통합 흐름은 [`search`](../search/README.md)에서 이어서 살펴봅니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 최신 비동기 요청만 유지 (useFuture · latest)' 사례를 열고 다음을 해 봅니다.

1. 'A 요청' 다음 'B 요청'을 눌러 A가 superseded로 취소되는 것을 확인합니다.
2. 'B 완료'를 누른 뒤 'A 완료'를 눌러도 최종 표시 결과가 B#2로 유지되는 것을 확인합니다.
3. '취소된 실행 지연 오류 발생 (late-rejection)'을 눌러 화면 상태 변경 없이 futureDiagnostics에만 기록되는지 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-future-latest.ts](./basic-future-latest.ts) | 완료 시점을 수동으로 제어하는 `createManualFutureDriver`와 `BasicFutureLatest` Model. |
| [basic-future-latest-view.tsx](./basic-future-latest-view.tsx) | 상태, 실행별 `signal.aborted`, 이벤트, `futureDiagnostics`를 보여 주는 React 화면. |
| [basic-future-latest.test.ts](./basic-future-latest.test.ts) | 완료 역전(`B` 후 `A`), 명시적 `abort`, `late-rejection` 진단을 검증합니다. |
| [basic-future-latest-view.test.tsx](./basic-future-latest-view.test.tsx) | 버튼 조작으로 결과 유지와 취소 상태를 확인합니다. |

## 사용

```tsx
const driver = createManualFutureDriver()
const model = Behavon.createModel(BasicFutureLatest, driver)
root.render(<BasicFutureLatestView model={model} />)
// 화면을 내린 뒤
model.dispose()
```
