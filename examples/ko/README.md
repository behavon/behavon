# Behavon 예제

사용 사례별 예제입니다. 이 디렉터리는 behavon과 별개의 package이며, 배포되는 `behavon` package의 공개 API만 씁니다.

## 실행

```sh
# 저장소 루트에서 behavon을 먼저 빌드합니다
npm run build

cd examples
npm install
npm test
```

`npm test`는 typecheck, [lint](../../docs/ko/lint.md), 예제 테스트를 실행합니다. `npm run demo:ko`는 브라우저에서 사례를 골라 보는 [데모 앱](./demo/)을 엽니다.

## 목록

| 예제 | 보여 주는 기능 |
| --- | --- |
| [counter](./counter/) | state, Port 선언과 `useExport`, React 연결 |
| [todo-list](./todo-list/) | reducer로 상태 전이, 파생 값, 영역별 snapshot, Presenter 분리 |
| [team-board](./team-board/) | 여러 Model 조립, Signal→Slot 연결, 파생 Model, Effect 정리, 비동기 저장 |
| [search](./search/) | `useFuture`의 `latest`, 취소, 진행 상태 표시 |
| [upload-queue](./upload-queue/) | `useFuture`의 `serial`, 순서대로 처리 |
| [chat](./chat/) | `useResource`로 WebSocket 열고 닫기, 끊김 처리 |
| [db-session](./db-session/) | `useResource` action, 진행 중인 query 취소 |
| [quote-request](./quote-request/) | 여러 공급자에게 요청하고 응답 모으기 |
| [bank-transfer](./bank-transfer/) | 여러 Model에 걸친 transaction, 실패 시 되돌리기 |
| [library-circulation](./library-circulation/) | 여러 Model에 걸친 연쇄 transaction과 작업 단위 History(Undo/Redo) |
| [api-server](./api-server/) | HTTP 요청을 Signal로 받아 서비스·저장소로 처리, 종료 순서 |
| [market-simulation](./market-simulation/) | 큰 Model graph, 결정적 재현, transaction |
| [traffic-light](./traffic-light/) | `useMachine`으로 유한 상태기계, 규칙 하나로 여러 상태 처리 |
| [turnstile](./turnstile/) | 입력을 상태에 넣고 규칙이 꺼내 쓰기 |
| [vending-machine](./vending-machine/) | 동전과 재고를 토큰으로 두고 쓰고 얻기 |
| [elevator](./elevator/) | 조건이 있는 규칙, 맞는 규칙이 여럿일 때 고르기 |
| [media-player](./media-player/) | 상태 안의 상태, 안쪽에 적용되는 규칙 |
| [boolean-simplifier](./boolean-simplifier/) | 논리 법칙으로 식 줄이기, 적용된 규칙 보기 |
| [peano-arithmetic](./peano-arithmetic/) | 수를 구조로 적고 규칙으로 덧셈·곱셈 |
| [lambda-calculus](./lambda-calculus/) | 타입 없는 람다 항 줄이기, 끝나지 않는 계산의 횟수 제한 |
| [forward-chaining](./forward-chaining/) | 사실에서 새 사실 끌어내기, 이미 있는 사실은 다시 만들지 않기 |
| [linear-logic-kitchen](./linear-logic-kitchen/) | 쓰면 없어지는 재료로 추론하기 |
| [reflective-order](./reflective-order/) | `useMachine`으로 재작성 규칙 실행, 실행 중인 다른 머신의 규칙 바꾸기 |
| [grid-rollup](./grid-rollup/) | `useArrayState`로 바뀐 행만 다시 더하기, 상위 Model이 `useModel`로 합계를 읽고 행 개수를 정하는 계층 집계 |
| [grid-events](./grid-events/) | 같은 격자를 `useConnect`로 잇기: 합계가 바뀐 행만 Signal로 알리고 Slot에서 받기, 서로 모르는 두 Model을 바깥 Model이 연결 |
| [demo](./demo/) | 위 사례를 한 React 앱에서 골라 보기 |

## 공통 규칙

- Model과 Port는 모듈 최상위에 정의합니다.
- 바깥에 공개하는 Signal과 snapshot은 `createPort`로 선언하고 `useExport`로 엽니다.
- React 컴포넌트에는 화면 로직만 둡니다. 상태 계산은 Model에 둡니다.
- React 화면을 먼저 내린 뒤 Model을 `dispose()`합니다.
- 각 예제는 같은 디렉터리의 테스트로 동작을 확인합니다.
