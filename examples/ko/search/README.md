# 실시간 검색과 이전 요청 취소

입력할 때마다 검색하고, 아직 끝나지 않은 이전 검색은 취소합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `search` · **분류**: Integrated · 간단한 통합 · **주제**: 비동기 작업과 자원 수명
- **언제 보는가**: 검색창에 글자를 연속 입력할 때 진행 중인 이전 API 요청을 자동 취소하고 경쟁 조건(race condition)을 없앨 때
- **테마 키워드**: `#비동기·네트워크·자원` `#React 화면 연결`
<!-- catalog-meta:end -->

1. **목적** — 글자를 칠 때마다 검색하고, 새 검색이 시작되면 이전 검색을 취소합니다.
2. **사용 기능** — `useFuture`, `FutureCancellationError`, `useState`, `useEffect`
3. **선행 지식** — [기초: 최신 비동기 요청만 유지 (useFuture · latest)](../basic-future-latest/), [기초: 부수효과와 정리 순서 (useEffect)](../basic-effect/)
4. **실행과 관찰** — '사과', '배', '포도' 같은 과일 이름을 넣습니다. 0.3초 뒤에 결과가 나옵니다. '느림'을 넣으면 2초가 걸립니다. 과일 이름이 아니라서 결과는 0건입니다. '느림'을 넣고 2초가 지나기 전에 '배'로 바꿉니다. 기록에 '취소: 느림'이 남습니다. 글자를 하나 칠 때마다 검색이 시작되고 앞의 검색은 취소되어, 기록이 빨리 길어집니다.
5. **직접 해보기** — 검색어가 2글자 미만일 때는 요청을 보내지 않고 즉시 결과를 비우도록 search Signal 핸들러의 조건을 바꿔 보세요.
6. **관련 예제** — [기초: 최신 비동기 요청만 유지 (useFuture · latest)](../basic-future-latest/), [순차 업로드 대기열](../upload-queue/), [다중 공급자 병렬 견적 비교](../quote-request/)

## 보여 주는 기능

- [`useFuture`](../../../docs/ko/api/useFuture.md)의 `"latest"`: 새 검색이 이전 검색을 취소
- 실행마다 받는 취소 신호(`AbortSignal`, factory의 `context.signal`)를 서버 호출에 넘겨, 취소된 요청이 실제로 멈춤
- `pending`·`fulfilled`·`rejected` 구독으로 활동 기록(시작·완료·취소·실패)
- `FutureCancellationError`로 취소와 실패를 구분
- 새 검색이 진행되는 동안 이전 결과를 그대로 보여 줌. 검색어를 비우면 진행 중인 검색을 `abort()`하고 결과도 지워, 다음 검색에서 다시 나오지 않음

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '실시간 검색과 이전 요청 취소' 사례를 열고 다음을 해 봅니다.

1. '사과', '배', '포도' 같은 과일 이름을 넣습니다. 0.3초 뒤에 결과가 나옵니다.
2. '느림'을 넣으면 2초가 걸립니다. 과일 이름이 아니라서 결과는 0건입니다.
3. '느림'을 넣고 2초가 지나기 전에 '배'로 바꿉니다. 기록에 '취소: 느림'이 남습니다.
4. 글자를 하나 칠 때마다 검색이 시작되고 앞의 검색은 취소되어, 기록이 빨리 길어집니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [search.ts](./search.ts) | `Search` Model. input은 `SearchApi`입니다. 상태는 `idle`·`searching`·`done`·`failed`입니다. |
| [search-view.tsx](./search-view.tsx) | 검색창, 상태, 결과, 기록을 보여 줍니다. |
| [fake-search-api.ts](./fake-search-api.ts) | 응답을 직접 보내는 테스트용 서버. 요청마다 받은 취소 신호(`AbortSignal`)가 켜졌는지 확인할 수 있습니다. |
| [search.test.ts](./search.test.ts) | 취소, 기록 순서, 이전 결과 유지, 비운 검색어, 실패, 종료를 확인합니다. |
| [search-view.test.tsx](./search-view.test.tsx) | 화면에서 입력하며 검색하는 흐름을 확인합니다. |

## 사용

```tsx
declare const api: SearchApi // 검색 서버 클라이언트
const search = Behavon.createModel(Search, api)
root.render(<SearchView search={search} />)
// 화면을 내린 뒤
search.dispose() // 진행 중인 요청도 취소됩니다
```
