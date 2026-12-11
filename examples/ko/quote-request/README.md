# 다중 공급자 병렬 견적 비교

여러 공급자에게 한 번에 견적을 요청하고 응답을 모읍니다. 응답은 도착한 순서대로 쌓이고, 제안 중 합계가 가장 낮은 것을 보여 줍니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `quote-request` · **분류**: Integrated · 간단한 통합 · **주제**: 비동기 작업과 자원 수명
- **언제 보는가**: 응답 속도가 다른 여러 공급자 Model에 동시에 요청을 뿌리고 도착하는 순서대로 실시간 최저가를 갱신할 때
- **테마 키워드**: `#비동기·네트워크·자원` `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적** — 공급자 세 곳에 같은 견적을 요청하고, 오는 대로 모아 최저가를 고릅니다.
2. **사용 기능** — `usePort`, `useSignal`, `useSlot`, `useConnect`
3. **선행 지식** — [기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules)](../basic-connect/)
4. **실행과 관찰** — 품목에 '펜', 수량에 10을 넣고 요청합니다. 0.4초, 0.9초, 1.5초에 응답이 하나씩 오고 최저가가 1100원, 1000원, 900원으로 바뀝니다. '나사'를 요청하면 가나상사가 공급 불가로 답합니다. '볼트'는 다라유통, '와셔'는 마바물산이 공급하지 않습니다. '펜'을 요청하고 응답이 다 오기 전에 '자'를 요청합니다. 앞 요청의 늦은 응답은 목록에 섞이지 않습니다.
5. **직접 해보기** — 네 번째 공급자를 다른 응답 지연 시간과 단가로 추가해 최저가가 도착 순서에 따라 갱신되는지 확인해 보세요.
6. **관련 예제** — [실시간 검색과 이전 요청 취소](../search/), [팀 보드](../team-board/), [회원 HTTP API 서버 아키텍처](../api-server/)

## 보여 주는 기능

- 하나의 Signal(`quoteRequested`)을 공급자마다 있는 Slot(`quote`)에 [`useConnect`](../../../docs/ko/api/useConnect.md)
- 요청 객체에 응답 함수 `reply`를 담아 보내고, 공급자가 비동기로 응답하면 state에 차례로 쌓기
- 새 요청을 보내면 이전 요청에 늦게 도착한 응답은 버림. 요청마다 번호(`round`)를 붙이고, `reply`는 state setter의 updater에서 번호를 비교합니다.
- 공급자 수가 정해져 있지 않으므로, 연결은 공급자마다 하나씩 만드는 `QuoteLink` Model이 맡음. Hook은 반복문 안에서 부를 수 없습니다.
- 화면에는 `QuoteScreenPort`(`view`, `request`) 타입으로 넘김

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '다중 공급자 병렬 견적 비교' 사례를 열고 다음을 해 봅니다.

1. 품목에 '펜', 수량에 10을 넣고 요청합니다. 0.4초, 0.9초, 1.5초에 응답이 하나씩 오고 최저가가 1100원, 1000원, 900원으로 바뀝니다.
2. '나사'를 요청하면 가나상사가 공급 불가로 답합니다. '볼트'는 다라유통, '와셔'는 마바물산이 공급하지 않습니다.
3. '펜'을 요청하고 응답이 다 오기 전에 '자'를 요청합니다. 앞 요청의 늦은 응답은 목록에 섞이지 않습니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [quote.ts](./quote.ts) | 요청(`QuoteRequest`)과 응답(`QuoteAnswer`: 제안·공급 불가·오류) 타입. |
| [supplier.ts](./supplier.ts) | `Supplier` Model. input은 이름과 가격표 함수 `priceOf`입니다. |
| [quote-board.ts](./quote-board.ts) | `QuoteBoard` Model, 연결용 `QuoteLink` Model, 조립 함수 `createQuoteRequest`. |
| [quote-view.tsx](./quote-view.tsx) | 품목·수량 입력, 응답 목록, 최저가. |
| [fake-price-source.ts](./fake-price-source.ts) | 가격을 직접 응답하는 테스트용 가격표. |
| [quote-request.test.ts](./quote-request.test.ts) | 모든 공급자에게 전달, 도착 순서, 최저가, 새 요청과 늦은 응답, 같은 tick의 두 요청, 잘못된 입력, 종료 뒤 응답을 확인합니다. |
| [quote-view.test.tsx](./quote-view.test.tsx) | 화면에서 요청하고 응답과 최저가를 확인합니다. |

## 주의

- 응답 함수 `reply`는 새 요청 뒤나 `QuoteBoard`가 종료된 뒤에도 불릴 수 있습니다. 그래서 `reply` 안에서는 [`useMutable`](../../../docs/ko/api/useMutable.md) handle을 쓰지 않고 `useState` setter만 씁니다. 종료된 Model의 `useMutable` handle은 오류를 내고, setter는 아무 일도 하지 않습니다.

## 사용

```tsx
declare function fetchPrice(supplier: string, item: string, quantity: number): Promise<number | undefined> // 공급자 가격 조회
const { board, dispose } = createQuoteRequest([
  { name: "가나상사", priceOf: (item, quantity) => fetchPrice("ganada", item, quantity) },
  { name: "다라유통", priceOf: (item, quantity) => fetchPrice("dara", item, quantity) },
])
root.render(<QuoteView board={board} />)
// 화면을 내린 뒤
dispose()
```
