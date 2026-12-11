# 기초: 비동기 직렬 대기열 (useFuture · serial)

진행 중인 작업이 끝날 때까지 다음 요청의 `factory` 호출을 대기열에 쌓아 순서대로 실행합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-future-serial` · **분류**: Basic · 기능별 기초 · **주제**: 비동기 동시성
- **언제 보는가**: 여러 비동기 작업을 겹치지 않게 한 번에 하나씩 넣은 순서대로 실행·취소해야 할 때
- **테마 키워드**: `#비동기·네트워크·자원`
<!-- catalog-meta:end -->

1. **목적** — `concurrency: "serial"`에서 A가 실행 중일 때 B를 요청하면 A가 완료되기 전까지 B의 `factory` 자체가 호출되지 않음을 직접 확인합니다.
2. **사용 기능** — [`useFuture`](../../../docs/ko/api/useFuture.md)(`concurrency: "serial"`, `start()`, `abort()`, `pending`/`fulfilled`/`rejected`), `FutureCancellationError`.
3. **선행 지식** — [`basic-future-latest`](../basic-future-latest/README.md)와 나란히 보면 두 동시성 정책의 차이가 분명해지며, 단독으로 먼저 실행해도 됩니다.
4. **실행과 관찰** — `A 추가` 다음 `B 추가`를 누르면 `started`는 `A#1`뿐이고 `queued`에 `B#2`가 남습니다. 이때 `B 완료`를 눌러도 B는 아직 시작되지 않아 아무 일도 일어나지 않으며, `A 완료`를 누르는 즉시 `started`가 `A#1, B#2`로 바뀌고 이어서 `B 완료`로 전체가 끝납니다.
5. **직접 해보기** — `A 추가` → `B 추가` 상태에서 `진행 중 작업 취소 (abort)`를 눌러 현재 작업이 취소될 때 대기열이 어떻게 정리되는지 확인하거나, `{ concurrency: "serial" }`을 `"latest"`로 바꿔 B 추가 즉시 A가 취소되는 동작과 비교해 봅니다.
6. **관련 예제** — 최신 요청만 유지하는 [`basic-future-latest`](../basic-future-latest/README.md)와 비교하고, 파일 업로드 대기열 통합 예제인 [`upload-queue`](../upload-queue/README.md)로 확장합니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 비동기 직렬 대기열 (useFuture · serial)' 사례를 열고 다음을 해 봅니다.

1. 'A 추가' 다음 'B 추가'를 눌러 started에는 A#1만 있고 B#2는 queued에 머무는지 확인합니다.
2. 'A 완료'를 눌러 A#1이 끝남과 동시에 B#2가 started로 넘어가는지 확인합니다.
3. 'B 완료'를 눌러 두 작업이 순서대로 완료되는지 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-future-serial.ts](./basic-future-serial.ts) | `factory` 시작 시점을 기록하는 `createManualSerialDriver`와 `BasicFutureSerial` Model. |
| [basic-future-serial-view.tsx](./basic-future-serial-view.tsx) | 대기 중(`queued`), 시작됨(`started`), 완료됨(`completed`), 취소됨(`cancelled`) 목록을 표시하는 React 화면. |
| [basic-future-serial.test.ts](./basic-future-serial.test.ts) | A 완료 전 B 미시작 보장과 `abortCurrent` 동작을 검증합니다. |
| [basic-future-serial-view.test.tsx](./basic-future-serial-view.test.tsx) | 화면 버튼으로 직렬 진행 순서를 검증합니다. |

## 사용

```tsx
const driver = createManualSerialDriver()
const model = Behavon.createModel(BasicFutureSerial, driver)
root.render(<BasicFutureSerialView model={model} />)
// 화면을 내린 뒤
model.dispose()
```
