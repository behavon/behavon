# 순차 업로드 대기열

파일 여러 개를 한 번에 맡기면 하나씩 차례로 올립니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `upload-queue` · **분류**: Integrated · 간단한 통합 · **주제**: 비동기 작업과 자원 수명
- **언제 보는가**: 여러 파일 업로드를 대기열에 쌓아 한 번에 하나씩 순서대로 보내고 진행 중 항목만 골라 취소할 때
- **테마 키워드**: `#비동기·네트워크·자원` `#React 화면 연결`
<!-- catalog-meta:end -->

1. **목적** — 파일을 줄 세워 한 번에 하나씩 올립니다.
2. **사용 기능** — `useFuture`, `FutureCancellationError`, `useState`
3. **선행 지식** — [기초: 비동기 직렬 대기열 (useFuture · serial)](../basic-future-serial/)
4. **실행과 관찰** — 'a, b, c'를 넣고 올리기를 누릅니다. 하나에 1초씩 차례로 끝납니다. 올라가는 중에 '지금 올리는 파일 취소'를 누릅니다. 그 파일은 취소되고 다음 파일이 이어서 올라갑니다. '실패.txt, d'를 올립니다. 이름에 '실패'가 들어간 파일만 실패하고 다음 파일은 계속됩니다. '완료 항목 지우기'는 완료된 줄만 지웁니다. 실패하거나 취소된 줄은 남습니다.
5. **직접 해보기** — 실패한 항목만 다시 대기열에 넣는 '실패 항목 재시도' Signal을 추가해 serial 대기열 뒤로 순서대로 실행되게 해 보세요.
6. **관련 예제** — [기초: 비동기 직렬 대기열 (useFuture · serial)](../basic-future-serial/), [실시간 검색과 이전 요청 취소](../search/), [DB 세션과 진행 중 쿼리 정리](../db-session/)

## 보여 주는 기능

- [`useFuture`](../../../docs/ko/api/useFuture.md)의 `"serial"`: 앞 업로드가 끝나야 다음 업로드를 시작. 실제로 차례가 온 파일만 `pending`이 됩니다.
- `pending`·`fulfilled`·`rejected` 구독으로 파일마다 상태(대기·업로드 중·완료·실패·취소) 갱신
- `abort()`는 지금 올리는 파일만 취소하고, 기다리던 파일은 계속 올라감
- Model이 종료되면 올리는 중인 파일은 취소되고, 기다리던 파일은 시작하지 않음
- [`useMutable`](../../../docs/ko/api/useMutable.md)로 다시 평가할 필요 없는 다음 번호 기억

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '순차 업로드 대기열' 사례를 열고 다음을 해 봅니다.

1. 'a, b, c'를 넣고 올리기를 누릅니다. 하나에 1초씩 차례로 끝납니다.
2. 올라가는 중에 '지금 올리는 파일 취소'를 누릅니다. 그 파일은 취소되고 다음 파일이 이어서 올라갑니다.
3. '실패.txt, d'를 올립니다. 이름에 '실패'가 들어간 파일만 실패하고 다음 파일은 계속됩니다.
4. '완료 항목 지우기'는 완료된 줄만 지웁니다. 실패하거나 취소된 줄은 남습니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [upload-queue.ts](./upload-queue.ts) | `UploadQueue` Model. input은 `UploadApi`입니다. |
| [upload-queue-view.tsx](./upload-queue-view.tsx) | 파일 이름 입력, 진행 상황, 취소·지우기 버튼. |
| [fake-upload-api.ts](./fake-upload-api.ts) | 업로드를 직접 끝내는 테스트용 서버. |
| [upload-queue.test.ts](./upload-queue.test.ts) | 순서, 중간 추가, 취소, 실패, 지우기, 종료를 확인합니다. |
| [upload-queue-view.test.tsx](./upload-queue-view.test.tsx) | 화면에서 파일을 맡기고 진행 상황을 확인합니다. |

## 사용

```tsx
declare const api: UploadApi // 업로드 서버 클라이언트
const queue = Behavon.createModel(UploadQueue, api)
root.render(<UploadQueueView queue={queue} />)
// 화면을 내린 뒤
queue.dispose()
```
