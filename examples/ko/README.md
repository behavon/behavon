# Behavon 예제

사용 사례별 예제 62개(Basic 22 · Integrated 19 · Showcase 21)입니다. 이 디렉터리는 `behavon`과 별개의 package이며, 배포되는 `behavon` package의 공개 API만 씁니다. ([루트 안내판](../README.md) · [English](../en/README.md))

## 실행

```sh
# 저장소 루트에서 behavon을 먼저 빌드합니다
npm run build

cd examples
npm install
npm run demo:ko   # 브라우저에서 길잡이 홈 + 14개 테마 키워드 필터로 탐색
npm test          # 타입 검사 · README 코드 추출 · lint · 카탈로그 및 전체 테스트
```

`npm test`는 typecheck, README 코드 추출 타입 검사, [lint](../../docs/ko/lint.md), 공개 API 전수 대응표 및 태그 무결성 검사([feature-catalog.test.ts](../feature-catalog.test.ts)), 한·영 대응 및 데모 빌드 검사([parity.test.ts](../parity.test.ts)), 전체 예제 테스트를 실행합니다. `npm run demo:ko`는 README를 먼저 읽지 않고 열어도 추천 6단계 코스와 다중 키워드 칩 필터로 원하는 사례를 바로 고를 수 있는 [데모 앱](./demo/)을 엽니다.

## 예제를 고르는 세 가지 깊이

| 분류 | 질문 | 범위 |
| --- | --- | --- |
| **Basic · 기능별 기초** | 이 공개 기능 하나를 쓰면 무엇이 달라지나? | 공개 API 하나와 최소한의 준비 코드로 입력 하나를 바꿔 결과 차이를 확인 |
| **Integrated · 간단한 통합** | 이 기능들을 어떻게 연결하나? | 입력부터 상태 전이·비동기·트랜잭션·화면 출력까지 이어지는 작은 흐름 |
| **Showcase · 테마별 응용** | 내 도메인 문제에 어떻게 적용하나? | 서버·시뮬레이션·편집기·아키텍처 비교·논리/언어 구현과 핵심 규칙 변경 과제 |

모든 예제의 제목, 고정 ID, 진입 이유(**언제 보는가**), 14개 테마 키워드, 그리고 공개 API 전수 대응표(`behavon`, `behavon/inspector`, `behavon/eslint`, `behavon/time`, `behavon/testing`)는 [catalog.ts](../catalog.ts) 한 곳에서 정의되어 아래 색인과 데모 앱에 자동 반영·검증됩니다.

<!-- catalog-index:start (generated from catalog.ts; npm run docs:examples-index) -->

## 처음 시작하는 추천 6단계 코스

처음 Behavon 예제를 본다면 아래 6개를 순서대로 열어 보는 것만으로 상태·React 연결·모델 조립·비동기 취소·트랜잭션 롤백의 핵심 흐름을 모두 익힐 수 있습니다.

| 단계 | 예제 (`id` · 제목) | 언제 보는가 |
| --- | --- | --- |
| 1 | [`basic-state`](./basic-state/) · 기초: 상태 갱신 (useState) | React 밖의 Model에서 상태를 선언하고 일반 값 교체와 함수형 누적 갱신의 차이를 처음 확인할 때 |
| 2 | [`counter`](./counter/) · 카운터 | Model 하나를 만들어 Port·Snapshot으로 React 버튼 화면에 연결하는 가장 작은 끝단 흐름을 볼 때 |
| 3 | [`todo-list`](./todo-list/) · 할 일 목록 | 도메인 리듀서와 Presenter Model을 분리하고 헤더·목록·하단 요약 영역별로 필요한 부분만 갱신할 때 |
| 4 | [`team-board`](./team-board/) · 팀 보드 | 팀원·작업·요약처럼 역할이 다른 여러 Model을 Signal·Slot으로 조립하고 변경 시 비동기 저장까지 이을 때 |
| 5 | [`search`](./search/) · 실시간 검색과 이전 요청 취소 | 검색창에 글자를 연속 입력할 때 진행 중인 이전 API 요청을 자동 취소하고 경쟁 조건(race condition)을 없앨 때 |
| 6 | [`bank-transfer`](./bank-transfer/) · 다중 계좌 원자적 이체 | 출금·입금·수수료 계좌처럼 여러 독립 Model의 잔액을 한 트랜잭션으로 묶어 잔액 부족 시 전체 롤백할 때 |

## 관심 테마·키워드별 찾아보기

하나의 예제가 여러 영역(예: `ecs` → 게임·시뮬레이션 + 대규모 배열 + 아키텍처)에 걸쳐 있습니다. 관심 있는 키워드를 펼쳐 바로 이동하세요. 브라우저 데모(`npm run demo:ko`)에서는 여러 키워드 칩을 동시에 눌러 교집합으로 필터링할 수 있습니다.

### 핵심 메커니즘

<details>
<summary><strong>#상태와 파생 계산</strong> (10) — Model 내부의 상태 선언, 리듀서 전이, 메모이제이션과 비반응 버퍼</summary>

- [`basic-state`](./basic-state/) **기초: 상태 갱신 (useState)** — React 밖의 Model에서 상태를 선언하고 일반 값 교체와 함수형 누적 갱신의 차이를 처음 확인할 때
- [`basic-reducer`](./basic-reducer/) **기초: 리듀서 전이 (useReducer)** — 여러 명령의 상태 변경과 유효성 불변식을 하나의 순수 reducer 함수로 모으고 싶을 때
- [`basic-memo`](./basic-memo/) **기초: 파생 값 메모이제이션 (useMemo · useCallback)** — 관련 상태가 바뀔 때만 파생 목록을 다시 계산하고 불필요한 참조 변경을 막고 싶을 때
- [`basic-mutable`](./basic-mutable/) **기초: 비반응 가변 버퍼 (useMutable)** — Model 재평가를 일으키지 않고 중간 기록·캐시·인스턴스 참조를 조용히 담아 두어야 할 때
- [`basic-external-store`](./basic-external-store/) **기초: 외부 JS 스토어 구독 (useSyncExternalStore)** — 기존 외부 상태 저장소나 브라우저 API 변화를 Behavon Model 안으로 끌어와 반응시키고 싶을 때
- [`basic-array-state`](./basic-array-state/) **기초: 배열 경로 갱신과 dirty 추적 (useArrayState)** — 큰 배열이나 표에서 전체를 다시 돌지 않고 방금 바뀐 행·칸 인덱스만 찾아 처리하고 싶을 때
- [`basic-effect`](./basic-effect/) **기초: 부수효과와 정리 순서 (useEffect)** — 상태 확정 뒤 외부 구독을 열고 의존성 변경이나 Model 종료 때 이전 구독을 먼저 정리하고 싶을 때
- [`counter`](./counter/) **카운터** — Model 하나를 만들어 Port·Snapshot으로 React 버튼 화면에 연결하는 가장 작은 끝단 흐름을 볼 때
- [`selection-totals`](./selection-totals/) **Selection 그룹 합과 비율** — 그룹 이동과 필터에 따른 합계·분모 및 실행 경로를 확인할 때
- [`todo-list`](./todo-list/) **할 일 목록** — 도메인 리듀서와 Presenter Model을 분리하고 헤더·목록·하단 요약 영역별로 필요한 부분만 갱신할 때

</details>

<details>
<summary><strong>#React 화면 연결</strong> (15) — Port로 명령과 Snapshot을 공개하고 필요한 영역의 컴포넌트만 선택 갱신</summary>

- [`mobility-analytics`](./mobility-analytics/) **도시 이동 분석 대시보드** — 합성 이동 데이터의 필터·집계와 실제 실행 경로를 함께 확인할 때
- [`analytics-benchmark`](./analytics-benchmark/) **도시 이동 분석 엔진 비교** — 합성 이동 데이터의 필터·집계와 실제 실행 경로를 함께 확인할 때
- [`basic-selection`](./basic-selection/) **기초: D3 행렬과 SVG 원 조인 (useSelection)** — 배열 데이터를 키 또는 중첩 행렬 위치 기준으로 화면 대상과 연결(Enter·Update·Exit)하는 기초를 볼 때
- [`basic-port-snapshot`](./basic-port-snapshot/) **기초: Port 공개와 부분 Snapshot (createPort · useSnapshot)** — Model의 공개 인터페이스를 선언하고 바뀐 하위 영역의 React 컴포넌트만 골라 다시 그리고 싶을 때
- [`basic-external-store`](./basic-external-store/) **기초: 외부 JS 스토어 구독 (useSyncExternalStore)** — 기존 외부 상태 저장소나 브라우저 API 변화를 Behavon Model 안으로 끌어와 반응시키고 싶을 때
- [`counter`](./counter/) **카운터** — Model 하나를 만들어 Port·Snapshot으로 React 버튼 화면에 연결하는 가장 작은 끝단 흐름을 볼 때
- [`selection-totals`](./selection-totals/) **Selection 그룹 합과 비율** — 그룹 이동과 필터에 따른 합계·분모 및 실행 경로를 확인할 때
- [`selection-lab`](./selection-lab/) **D3 데이터 조인 5종 학습** — D3 대표 시각화 5종(문자·순위·트리·포스 그래프·호라이즌 차트)을 React+useSelection으로 학습할 때
- [`selection-observatory`](./selection-observatory/) **선택 지점 관측소** — 같은 시점의 순위·지역 합계·인접 관계와 선택 지점의 추이를 추적할 때
- [`todo-list`](./todo-list/) **할 일 목록** — 도메인 리듀서와 Presenter Model을 분리하고 헤더·목록·하단 요약 영역별로 필요한 부분만 갱신할 때
- [`team-board`](./team-board/) **팀 보드** — 팀원·작업·요약처럼 역할이 다른 여러 Model을 Signal·Slot으로 조립하고 변경 시 비동기 저장까지 이을 때
- [`search`](./search/) **실시간 검색과 이전 요청 취소** — 검색창에 글자를 연속 입력할 때 진행 중인 이전 API 요청을 자동 취소하고 경쟁 조건(race condition)을 없앨 때
- [`upload-queue`](./upload-queue/) **순차 업로드 대기열** — 여러 파일 업로드를 대기열에 쌓아 한 번에 하나씩 순서대로 보내고 진행 중 항목만 골라 취소할 때
- [`chat`](./chat/) **실시간 채팅과 WebSocket 수명** — WebSocket 연결 열기·닫기·예기치 않은 서버 끊김(lost) 감지와 재연결 상태를 깔끔하게 관리할 때
- [`mv-patterns`](./mv-patterns/) **MVP · MVVM · MVA 뷰 아키텍처 대조** — 온도·모드의 도메인 동작을 고정하고 같은 Thermostat 인스턴스에 MVP·MVVM·MVA를 붙여 화면 연결 차이를 비교할 때

</details>

<details>
<summary><strong>#다중 모델 조립·배선</strong> (15) — 상하위 Model 관찰(useModel), Signal·Slot 이벤트 배선(useConnect), 규칙 판단(useRules)</summary>

- [`basic-model-hierarchy`](./basic-model-hierarchy/) **기초: 하위 Model 관찰과 입력 전달 (useModel)** — 상위 Model이 하위 Model들의 반환값을 읽어 합산하거나 하위 입력을 갱신하고 싶을 때
- [`basic-connect`](./basic-connect/) **기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules)** — 서로 모르는 두 Model을 바깥에서 이벤트로 연결하거나 수신한 Signal 이력으로 규칙을 판단할 때
- [`basic-heartbeat`](./basic-heartbeat/) **기초: 공유 주기 타이머 (Heartbeat)** — 여러 Model이 각자 setInterval을 만들지 않고 하나의 주기 박동을 함께 구독해 시작·정지할 때
- [`basic-deadline`](./basic-deadline/) **기초: 만료 기한과 교체 (Deadline)** — 결제·인증 제한 시간처럼 만료 시점을 예약하고 재요청 시 이전 기한을 안전하게 교체할 때
- [`todo-list`](./todo-list/) **할 일 목록** — 도메인 리듀서와 Presenter Model을 분리하고 헤더·목록·하단 요약 영역별로 필요한 부분만 갱신할 때
- [`team-board`](./team-board/) **팀 보드** — 팀원·작업·요약처럼 역할이 다른 여러 Model을 Signal·Slot으로 조립하고 변경 시 비동기 저장까지 이을 때
- [`grid-rollup`](./grid-rollup/) **격자 부분 합계 집계** — 2차원 표에서 한 칸만 고쳤을 때 전체 행을 다시 더하지 않고 바뀐 행만 재계산해 상위 그룹 합계로 올릴 때
- [`grid-events`](./grid-events/) **격자 변경 이벤트 배선** — 서로 존재를 모르는 두 격자 Model을 바깥에서 useConnect로 이어 바뀐 행의 차이(delta)만 이벤트로 전달할 때
- [`quote-request`](./quote-request/) **다중 공급자 병렬 견적 비교** — 응답 속도가 다른 여러 공급자 Model에 동시에 요청을 뿌리고 도착하는 순서대로 실시간 최저가를 갱신할 때
- [`bank-transfer`](./bank-transfer/) **다중 계좌 원자적 이체** — 출금·입금·수수료 계좌처럼 여러 독립 Model의 잔액을 한 트랜잭션으로 묶어 잔액 부족 시 전체 롤백할 때
- [`library-circulation`](./library-circulation/) **도서관 대출·반납·예약과 실행 취소** — 도서·회원·예약 대기열에 걸친 연쇄 변경을 한 트랜잭션으로 확정하고 작업 단위로 Undo/Redo를 지원할 때
- [`api-server`](./api-server/) **회원 HTTP API 서버 아키텍처** — React 없이 Node.js HTTP 게이트웨이·인증 서비스·저장소를 Model로 조립하고 역순으로 안전 종료할 때
- [`market-simulation`](./market-simulation/) **다중 투자자 거래소 시뮬레이션** — 시계·거래소·여러 투자자 Model 그래프를 조립해 시드 기반 결정적 체결 시뮬레이션과 원자적 정산을 돌릴 때
- [`subject-oriented-editor`](./subject-oriented-editor/) **주체 지향(SOP) 문서 편집기 합성** — 편집·버전·잠금을 직접 결합하지 않고, 독립 Subject를 합성하는 DocumentPort에서 저장 시 버전 기록과 잠금 차단 정책을 정할 때
- [`mv-patterns`](./mv-patterns/) **MVP · MVVM · MVA 뷰 아키텍처 대조** — 온도·모드의 도메인 동작을 고정하고 같은 Thermostat 인스턴스에 MVP·MVVM·MVA를 붙여 화면 연결 차이를 비교할 때

</details>

<details>
<summary><strong>#비동기·네트워크·자원</strong> (10) — 이전 요청 자동 취소(latest), 직렬 대기열(serial), 소켓·세션 열기/닫기 수명주기</summary>

- [`basic-effect`](./basic-effect/) **기초: 부수효과와 정리 순서 (useEffect)** — 상태 확정 뒤 외부 구독을 열고 의존성 변경이나 Model 종료 때 이전 구독을 먼저 정리하고 싶을 때
- [`basic-resource`](./basic-resource/) **기초: 외부 자원 열기·정상 닫기·강제 중단 (useResource)** — 소켓·DB 연결처럼 열고 닫는 자원에서 진행 중 작업을 기다려 닫기(close)와 즉시 중단(abort)을 구분할 때
- [`basic-future-latest`](./basic-future-latest/) **기초: 최신 비동기 요청만 유지 (useFuture · latest)** — 새 비동기 요청이 시작되면 이전 요청을 자동 취소하고 뒤늦게 도착한 낡은 응답·오류를 버려야 할 때
- [`basic-future-serial`](./basic-future-serial/) **기초: 비동기 직렬 대기열 (useFuture · serial)** — 여러 비동기 작업을 겹치지 않게 한 번에 하나씩 넣은 순서대로 실행·취소해야 할 때
- [`team-board`](./team-board/) **팀 보드** — 팀원·작업·요약처럼 역할이 다른 여러 Model을 Signal·Slot으로 조립하고 변경 시 비동기 저장까지 이을 때
- [`search`](./search/) **실시간 검색과 이전 요청 취소** — 검색창에 글자를 연속 입력할 때 진행 중인 이전 API 요청을 자동 취소하고 경쟁 조건(race condition)을 없앨 때
- [`upload-queue`](./upload-queue/) **순차 업로드 대기열** — 여러 파일 업로드를 대기열에 쌓아 한 번에 하나씩 순서대로 보내고 진행 중 항목만 골라 취소할 때
- [`chat`](./chat/) **실시간 채팅과 WebSocket 수명** — WebSocket 연결 열기·닫기·예기치 않은 서버 끊김(lost) 감지와 재연결 상태를 깔끔하게 관리할 때
- [`db-session`](./db-session/) **DB 세션과 진행 중 쿼리 정리** — DB 세션 위에서 쿼리가 돌고 있을 때 쿼리 완료 후 안전 종료(close)와 즉시 강제 종료(abort)를 처리할 때
- [`quote-request`](./quote-request/) **다중 공급자 병렬 견적 비교** — 응답 속도가 다른 여러 공급자 Model에 동시에 요청을 뿌리고 도착하는 순서대로 실시간 최저가를 갱신할 때

</details>

<details>
<summary><strong>#시간·주기·기한</strong> (3) — 공유 주기 타이머(Heartbeat), 만료 기한(Deadline), 단계별 시간 시뮬레이션</summary>

- [`basic-heartbeat`](./basic-heartbeat/) **기초: 공유 주기 타이머 (Heartbeat)** — 여러 Model이 각자 setInterval을 만들지 않고 하나의 주기 박동을 함께 구독해 시작·정지할 때
- [`basic-deadline`](./basic-deadline/) **기초: 만료 기한과 교체 (Deadline)** — 결제·인증 제한 시간처럼 만료 시점을 예약하고 재요청 시 이전 기한을 안전하게 교체할 때
- [`market-simulation`](./market-simulation/) **다중 투자자 거래소 시뮬레이션** — 시계·거래소·여러 투자자 Model 그래프를 조립해 시드 기반 결정적 체결 시뮬레이션과 원자적 정산을 돌릴 때

</details>

### 적용·시스템 영역

<details>
<summary><strong>#대규모 배열·고속 계산</strong> (9) — 다차원 배열·TypedArray 부분 경로 갱신, dirty 인덱스 추적, 실행 경계 성능 측정</summary>

- [`mobility-analytics`](./mobility-analytics/) **도시 이동 분석 대시보드** — 합성 이동 데이터의 필터·집계와 실제 실행 경로를 함께 확인할 때
- [`analytics-benchmark`](./analytics-benchmark/) **도시 이동 분석 엔진 비교** — 합성 이동 데이터의 필터·집계와 실제 실행 경로를 함께 확인할 때
- [`basic-array-state`](./basic-array-state/) **기초: 배열 경로 갱신과 dirty 추적 (useArrayState)** — 큰 배열이나 표에서 전체를 다시 돌지 않고 방금 바뀐 행·칸 인덱스만 찾아 처리하고 싶을 때
- [`basic-array-unsafe`](./basic-array-unsafe/) **기초: TypedArray 제자리 갱신 (setAt.unsafe)** — Float32Array 같은 숫자 버퍼를 복사 없이 제자리에서 고치면서 변경 인덱스만 수동 표시하고 싶을 때
- [`grid-rollup`](./grid-rollup/) **격자 부분 합계 집계** — 2차원 표에서 한 칸만 고쳤을 때 전체 행을 다시 더하지 않고 바뀐 행만 재계산해 상위 그룹 합계로 올릴 때
- [`grid-events`](./grid-events/) **격자 변경 이벤트 배선** — 서로 존재를 모르는 두 격자 Model을 바깥에서 useConnect로 이어 바뀐 행의 차이(delta)만 이벤트로 전달할 때
- [`ecs`](./ecs/) **ECS 물리·군집 시뮬레이션 실험실** — 게임·물리처럼 수많은 개체의 컴포넌트 열 배열을 매 프레임 고속 갱신하며 배열 전략과 체크포인트를 비교할 때
- [`ecs-verification`](./ecs-verification/) **대전략 게임 규모 ECS 검증 부하** — 프로빈스·국가·사단·장비 재고가 생기고 사라지는 대전략 게임 형태의 모델을 Behavon 위에 올려 기준 구현과 매 Tick 대조하고 규모별로 잴 때
- [`benchmark`](./benchmark/) **Behavon · Zustand · RTK 실행 경계 벤치마크** — 단순 원시값 갱신부터 부분 배열 집계·트랜잭션·분리 렌더까지 Zustand·Redux Toolkit과 정량 성능을 비교할 때

</details>

<details>
<summary><strong>#트랜잭션·롤백·실행 취소</strong> (6) — 여러 상태·여러 Model을 원자적으로 확정(commit)하거나 실패 시 롤백하고 이력을 되돌리기</summary>

- [`basic-transaction`](./basic-transaction/) **기초: 원자적 상태 확정과 롤백 (transaction)** — 두 개 이상의 상태를 함께 바꿀 때 조건 위반 시 변경 전으로 즉시 되돌리고 확정분만 Undo/Redo할 때
- [`basic-transaction-atomic`](./basic-transaction-atomic/) **기초: 반환값으로 이체 확정·되돌리기 (transaction.atomic)** — 여러 Model의 동기 응답을 받아 이체 전체의 확정 여부를 정할 때
- [`bank-transfer`](./bank-transfer/) **다중 계좌 원자적 이체** — 출금·입금·수수료 계좌처럼 여러 독립 Model의 잔액을 한 트랜잭션으로 묶어 잔액 부족 시 전체 롤백할 때
- [`library-circulation`](./library-circulation/) **도서관 대출·반납·예약과 실행 취소** — 도서·회원·예약 대기열에 걸친 연쇄 변경을 한 트랜잭션으로 확정하고 작업 단위로 Undo/Redo를 지원할 때
- [`market-simulation`](./market-simulation/) **다중 투자자 거래소 시뮬레이션** — 시계·거래소·여러 투자자 Model 그래프를 조립해 시드 기반 결정적 체결 시뮬레이션과 원자적 정산을 돌릴 때
- [`role-oriented-bank`](./role-oriented-bank/) **역할 지향(ROP) 동적 계좌 컨텍스트** — 계좌와 잔액을 유지하면서 Context에서 저축 역할을 붙였다 떼고 이체 역할의 수명을 작업 단위로 제한할 때

</details>

<details>
<summary><strong>#데이터 시각화·D3 조인</strong> (6) — D3 General Update Pattern(Enter·Update·Exit)으로 데이터와 화면 대상을 키·그룹별로 연결</summary>

- [`mobility-analytics`](./mobility-analytics/) **도시 이동 분석 대시보드** — 합성 이동 데이터의 필터·집계와 실제 실행 경로를 함께 확인할 때
- [`analytics-benchmark`](./analytics-benchmark/) **도시 이동 분석 엔진 비교** — 합성 이동 데이터의 필터·집계와 실제 실행 경로를 함께 확인할 때
- [`basic-selection`](./basic-selection/) **기초: D3 행렬과 SVG 원 조인 (useSelection)** — 배열 데이터를 키 또는 중첩 행렬 위치 기준으로 화면 대상과 연결(Enter·Update·Exit)하는 기초를 볼 때
- [`selection-totals`](./selection-totals/) **Selection 그룹 합과 비율** — 그룹 이동과 필터에 따른 합계·분모 및 실행 경로를 확인할 때
- [`selection-lab`](./selection-lab/) **D3 데이터 조인 5종 학습** — D3 대표 시각화 5종(문자·순위·트리·포스 그래프·호라이즌 차트)을 React+useSelection으로 학습할 때
- [`selection-observatory`](./selection-observatory/) **선택 지점 관측소** — 같은 시점의 순위·지역 합계·인접 관계와 선택 지점의 추이를 추적할 때

</details>

<details>
<summary><strong>#게임·시뮬레이션</strong> (3) — 개체·컴포넌트·시스템(ECS) 물리 월드와 다중 주체 거래소 시뮬레이션</summary>

- [`market-simulation`](./market-simulation/) **다중 투자자 거래소 시뮬레이션** — 시계·거래소·여러 투자자 Model 그래프를 조립해 시드 기반 결정적 체결 시뮬레이션과 원자적 정산을 돌릴 때
- [`ecs`](./ecs/) **ECS 물리·군집 시뮬레이션 실험실** — 게임·물리처럼 수많은 개체의 컴포넌트 열 배열을 매 프레임 고속 갱신하며 배열 전략과 체크포인트를 비교할 때
- [`ecs-verification`](./ecs-verification/) **대전략 게임 규모 ECS 검증 부하** — 프로빈스·국가·사단·장비 재고가 생기고 사라지는 대전략 게임 형태의 모델을 Behavon 위에 올려 기준 구현과 매 Tick 대조하고 규모별로 잴 때

</details>

<details>
<summary><strong>#서버·백엔드·세션</strong> (5) — React 없는 Node HTTP 게이트웨이·서비스·저장소 조립과 DB·WebSocket 세션 정리</summary>

- [`basic-resource`](./basic-resource/) **기초: 외부 자원 열기·정상 닫기·강제 중단 (useResource)** — 소켓·DB 연결처럼 열고 닫는 자원에서 진행 중 작업을 기다려 닫기(close)와 즉시 중단(abort)을 구분할 때
- [`chat`](./chat/) **실시간 채팅과 WebSocket 수명** — WebSocket 연결 열기·닫기·예기치 않은 서버 끊김(lost) 감지와 재연결 상태를 깔끔하게 관리할 때
- [`db-session`](./db-session/) **DB 세션과 진행 중 쿼리 정리** — DB 세션 위에서 쿼리가 돌고 있을 때 쿼리 완료 후 안전 종료(close)와 즉시 강제 종료(abort)를 처리할 때
- [`api-server`](./api-server/) **회원 HTTP API 서버 아키텍처** — React 없이 Node.js HTTP 게이트웨이·인증 서비스·저장소를 Model로 조립하고 역순으로 안전 종료할 때
- [`reflective-workflow`](./reflective-workflow/) **런타임 규칙 컴파일 주문 워크플로우** — 운영 중인 주문·결재 파이프라인에 감사·검수 단계를 서버 재시작 없이 정책 명령으로 실시간 삽입·제거할 때

</details>

<details>
<summary><strong>#아키텍처·합성·벤치마크</strong> (6) — MVP·MVVM·MVA 비교, 주체 지향(SOP)·역할 지향(ROP) 합성, Zustand·RTK 성능 대조</summary>

- [`api-server`](./api-server/) **회원 HTTP API 서버 아키텍처** — React 없이 Node.js HTTP 게이트웨이·인증 서비스·저장소를 Model로 조립하고 역순으로 안전 종료할 때
- [`ecs`](./ecs/) **ECS 물리·군집 시뮬레이션 실험실** — 게임·물리처럼 수많은 개체의 컴포넌트 열 배열을 매 프레임 고속 갱신하며 배열 전략과 체크포인트를 비교할 때
- [`subject-oriented-editor`](./subject-oriented-editor/) **주체 지향(SOP) 문서 편집기 합성** — 편집·버전·잠금을 직접 결합하지 않고, 독립 Subject를 합성하는 DocumentPort에서 저장 시 버전 기록과 잠금 차단 정책을 정할 때
- [`role-oriented-bank`](./role-oriented-bank/) **역할 지향(ROP) 동적 계좌 컨텍스트** — 계좌와 잔액을 유지하면서 Context에서 저축 역할을 붙였다 떼고 이체 역할의 수명을 작업 단위로 제한할 때
- [`mv-patterns`](./mv-patterns/) **MVP · MVVM · MVA 뷰 아키텍처 대조** — 온도·모드의 도메인 동작을 고정하고 같은 Thermostat 인스턴스에 MVP·MVVM·MVA를 붙여 화면 연결 차이를 비교할 때
- [`benchmark`](./benchmark/) **Behavon · Zustand · RTK 실행 경계 벤치마크** — 단순 원시값 갱신부터 부분 배열 집계·트랜잭션·분리 렌더까지 Zustand·Redux Toolkit과 정량 성능을 비교할 때

</details>

<details>
<summary><strong>#디버깅·검증·린트</strong> (4) — 변경 원인 추적(inspector), 상태 Diff·오프라인 재생, Hook ESLint 규칙과 오라클 대조 검증</summary>

- [`basic-inspector`](./basic-inspector/) **기초: 변경 원인 추적과 Hook 린트 (inspector · eslint)** — 상태가 왜 바뀌었는지 인과 이력·Diff·오프라인 재생으로 추적하고 ESLint Hook 검사 규칙을 확인할 때
- [`ecs-verification`](./ecs-verification/) **대전략 게임 규모 ECS 검증 부하** — 프로빈스·국가·사단·장비 재고가 생기고 사라지는 대전략 게임 형태의 모델을 Behavon 위에 올려 기준 구현과 매 Tick 대조하고 규모별로 잴 때
- [`benchmark`](./benchmark/) **Behavon · Zustand · RTK 실행 경계 벤치마크** — 단순 원시값 갱신부터 부분 배열 집계·트랜잭션·분리 렌더까지 Zustand·Redux Toolkit과 정량 성능을 비교할 때
- [`lolli-verification`](./lolli-verification/) **선형논리 해석기 대조 검증(Differential Testing)** — 규칙으로 짠 언어 해석기가 정확한지 독립 TypeScript 오라클과 1,020개 질의 및 시드 기반 속성 검사로 교차 검증할 때

</details>

### 규칙·언어 전문 영역 (선택 심화)

<details>
<summary><strong>#상태기계·업무 워크플로우</strong> (10) — 신호등·자판기·엘리베이터 같은 유한 상태기계와 주문·승인 업무 전이 규칙</summary>

- [`basic-machine`](./basic-machine/) **기초: 규칙 기반 상태기계 (useMachine)** — if/switch 분기 대신 패턴 매칭 규칙(rl·crl)으로 상태 전이와 실행 이력(trace)을 다루는 법을 처음 볼 때
- [`basic-machine-meta`](./basic-machine-meta/) **기초: 런타임 머신 규칙 교체와 리플렉션 (meta*)** — 실행 중인 머신의 규칙을 다른 감독 머신이 실시간으로 추가·삭제·교체하는 메타 리플렉션 기초를 볼 때
- [`traffic-light`](./traffic-light/) **신호등 상태기계** — 순환 상태 전이와 '어떤 색에서든 고장 상태로 즉시 이동'하는 와일드카드 규칙을 유한 상태기계로 짤 때
- [`turnstile`](./turnstile/) **개찰구 토큰 상태기계** — 동전 투입과 통과 같은 외부 입력을 토큰 묶음(bag)에 넣고 규칙이 이를 소비하며 잠금·해제를 전환할 때
- [`vending-machine`](./vending-machine/) **자판기 동전·재고 규칙** — 동전과 음료 재고를 수량 토큰(multiset)으로 표현해 구매·품절·동전 반환 규칙을 선언적으로 작성할 때
- [`elevator`](./elevator/) **엘리베이터 층 선택 전략** — 여러 호출 층 후보 중 조건부 규칙(crl)과 사용자 정의 우선순위(strategy)로 가장 가까운 층부터 이동할 때
- [`media-player`](./media-player/) **미디어 플레이어 중첩 상태** — 전원 켜짐(on) 안에 재생·일시정지 하위 상태를 중첩하고 전원 꺼짐 규칙 하나로 하위 상태를 통째로 정리할 때
- [`reflective-workflow`](./reflective-workflow/) **런타임 규칙 컴파일 주문 워크플로우** — 운영 중인 주문·결재 파이프라인에 감사·검수 단계를 서버 재시작 없이 정책 명령으로 실시간 삽입·제거할 때
- [`linear-logic-kitchen`](./linear-logic-kitchen/) **선형논리 자원 소비 레시피 추론** — 한 번 쓰면 사라지는 재료(선형 자원)와 계속 남는 도구를 구분해 가능한 조합 경로를 규칙으로 탐색할 때
- [`reflective-order`](./reflective-order/) **정책 머신 기반 실시간 주문 규칙 변경** — 정책 머신이 실행 중인 주문 머신의 환불·배송 가능 규칙을 운영 중 실시간으로 켜고 끄게 만들 때

</details>

<details>
<summary><strong>#논리·제약 해결·언어 구현</strong> (14) — 항 재작성(Term Rewriting), 람다 대수, 제약 전파, 메타 인터프리터, 선형논리(Lolli) 증명 탐색</summary>

- [`basic-machine-meta`](./basic-machine-meta/) **기초: 런타임 머신 규칙 교체와 리플렉션 (meta*)** — 실행 중인 머신의 규칙을 다른 감독 머신이 실시간으로 추가·삭제·교체하는 메타 리플렉션 기초를 볼 때
- [`reflective-workflow`](./reflective-workflow/) **런타임 규칙 컴파일 주문 워크플로우** — 운영 중인 주문·결재 파이프라인에 감사·검수 단계를 서버 재시작 없이 정책 명령으로 실시간 삽입·제거할 때
- [`boolean-simplifier`](./boolean-simplifier/) **부울 논리식 자동 간소화기** — 논리 대수 법칙을 항 재작성 규칙(rl)으로 적어 복합 논리식을 단계별로 줄이고 적용 법칙을 추적할 때
- [`peano-arithmetic`](./peano-arithmetic/) **페아노 구조적 자연수 산술** — 숫자 기본형 없이 zero와 s(N) 항 구조와 재작성 규칙 네 줄만으로 덧셈·곱셈 계산기를 정의해 볼 때
- [`lambda-calculus`](./lambda-calculus/) **람다 대수 β-축약과 발산 제어** — 타입 없는 람다 항의 변수 포획 방지 치환과 끝나지 않는 식의 최대 단계 제한(rewrite budget)을 구현할 때
- [`forward-chaining`](./forward-chaining/) **전방향 추론(Forward Chaining) 엔진** — 주어진 부모 사실 묶음에서 중복 사실을 만들지 않고 더 이상 새 결론이 안 나올 때(고정점)까지 관계를 추론할 때
- [`linear-logic-kitchen`](./linear-logic-kitchen/) **선형논리 자원 소비 레시피 추론** — 한 번 쓰면 사라지는 재료(선형 자원)와 계속 남는 도구를 구분해 가능한 조합 경로를 규칙으로 탐색할 때
- [`reflective-order`](./reflective-order/) **정책 머신 기반 실시간 주문 규칙 변경** — 정책 머신이 실행 중인 주문 머신의 환불·배송 가능 규칙을 운영 중 실시간으로 켜고 끄게 만들 때
- [`constraint-story-designer`](./constraint-story-designer/) **유한 도메인 제약 전파 이야기 설계기** — 인물·장소·결말 후보들 사이의 양립 불가 조건을 아크 일관성(Arc Consistency)으로 자동 가지치기하고 장르 규칙을 바꿀 때
- [`rule-compiler`](./rule-compiler/) **메타 규칙 검증기·역규칙 컴파일러** — 규칙을 뒤집을 때 잃어버린 입력을 복원할 수 있는지 검사하고, 미결정 변수가 없는 역규칙만 대상 머신에 설치할 때
- [`reflective-interpreter`](./reflective-interpreter/) **메타 순환 인터프리터와 Reflective Tower** — 규칙과 항을 데이터로 해석해 반복 변수의 구조 비교, 하위 항 적용 경로와 연료 한도를 관찰할 때
- [`strategy-language`](./strategy-language/) **재작성 실행 전략 DSL과 최적화기** — 도메인 규칙과 실행 정책을 분리하고 전략 최적화가 적용 순서·결과·예산 소진 여부를 보존하는지 비교할 때
- [`lolli-interpreter`](./lolli-interpreter/) **선형논리(Lolli) 목표 지향 증명 탐색기** — 선형 함의(-o)·곱(tensor)·선택(with)을 갖춘 Lolli 선형논리 언어를 순수 rl 규칙으로 증명 탐색하고 레시피를 확장할 때
- [`lolli-verification`](./lolli-verification/) **선형논리 해석기 대조 검증(Differential Testing)** — 규칙으로 짠 언어 해석기가 정확한지 독립 TypeScript 오라클과 1,020개 질의 및 시드 기반 속성 검사로 교차 검증할 때

</details>

## 1. Basic · 기능별 기초 (22)

| 예제 (`id` · 제목) | 언제 보는가 | 키워드 |
| --- | --- | --- |
| [`basic-state`](./basic-state/) · 기초: 상태 갱신 (useState) | React 밖의 Model에서 상태를 선언하고 일반 값 교체와 함수형 누적 갱신의 차이를 처음 확인할 때 | `#상태와 파생 계산` |
| [`basic-reducer`](./basic-reducer/) · 기초: 리듀서 전이 (useReducer) | 여러 명령의 상태 변경과 유효성 불변식을 하나의 순수 reducer 함수로 모으고 싶을 때 | `#상태와 파생 계산` |
| [`basic-memo`](./basic-memo/) · 기초: 파생 값 메모이제이션 (useMemo · useCallback) | 관련 상태가 바뀔 때만 파생 목록을 다시 계산하고 불필요한 참조 변경을 막고 싶을 때 | `#상태와 파생 계산` |
| [`basic-selection`](./basic-selection/) · 기초: D3 행렬과 SVG 원 조인 (useSelection) | 배열 데이터를 키 또는 중첩 행렬 위치 기준으로 화면 대상과 연결(Enter·Update·Exit)하는 기초를 볼 때 | `#데이터 시각화·D3 조인` `#React 화면 연결` |
| [`basic-mutable`](./basic-mutable/) · 기초: 비반응 가변 버퍼 (useMutable) | Model 재평가를 일으키지 않고 중간 기록·캐시·인스턴스 참조를 조용히 담아 두어야 할 때 | `#상태와 파생 계산` |
| [`basic-port-snapshot`](./basic-port-snapshot/) · 기초: Port 공개와 부분 Snapshot (createPort · useSnapshot) | Model의 공개 인터페이스를 선언하고 바뀐 하위 영역의 React 컴포넌트만 골라 다시 그리고 싶을 때 | `#React 화면 연결` |
| [`basic-external-store`](./basic-external-store/) · 기초: 외부 JS 스토어 구독 (useSyncExternalStore) | 기존 외부 상태 저장소나 브라우저 API 변화를 Behavon Model 안으로 끌어와 반응시키고 싶을 때 | `#React 화면 연결` `#상태와 파생 계산` |
| [`basic-model-hierarchy`](./basic-model-hierarchy/) · 기초: 하위 Model 관찰과 입력 전달 (useModel) | 상위 Model이 하위 Model들의 반환값을 읽어 합산하거나 하위 입력을 갱신하고 싶을 때 | `#다중 모델 조립·배선` |
| [`basic-array-state`](./basic-array-state/) · 기초: 배열 경로 갱신과 dirty 추적 (useArrayState) | 큰 배열이나 표에서 전체를 다시 돌지 않고 방금 바뀐 행·칸 인덱스만 찾아 처리하고 싶을 때 | `#대규모 배열·고속 계산` `#상태와 파생 계산` |
| [`basic-array-unsafe`](./basic-array-unsafe/) · 기초: TypedArray 제자리 갱신 (setAt.unsafe) | Float32Array 같은 숫자 버퍼를 복사 없이 제자리에서 고치면서 변경 인덱스만 수동 표시하고 싶을 때 | `#대규모 배열·고속 계산` |
| [`basic-connect`](./basic-connect/) · 기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules) | 서로 모르는 두 Model을 바깥에서 이벤트로 연결하거나 수신한 Signal 이력으로 규칙을 판단할 때 | `#다중 모델 조립·배선` |
| [`basic-heartbeat`](./basic-heartbeat/) · 기초: 공유 주기 타이머 (Heartbeat) | 여러 Model이 각자 setInterval을 만들지 않고 하나의 주기 박동을 함께 구독해 시작·정지할 때 | `#시간·주기·기한` `#다중 모델 조립·배선` |
| [`basic-deadline`](./basic-deadline/) · 기초: 만료 기한과 교체 (Deadline) | 결제·인증 제한 시간처럼 만료 시점을 예약하고 재요청 시 이전 기한을 안전하게 교체할 때 | `#시간·주기·기한` `#다중 모델 조립·배선` |
| [`basic-effect`](./basic-effect/) · 기초: 부수효과와 정리 순서 (useEffect) | 상태 확정 뒤 외부 구독을 열고 의존성 변경이나 Model 종료 때 이전 구독을 먼저 정리하고 싶을 때 | `#비동기·네트워크·자원` `#상태와 파생 계산` |
| [`basic-resource`](./basic-resource/) · 기초: 외부 자원 열기·정상 닫기·강제 중단 (useResource) | 소켓·DB 연결처럼 열고 닫는 자원에서 진행 중 작업을 기다려 닫기(close)와 즉시 중단(abort)을 구분할 때 | `#비동기·네트워크·자원` `#서버·백엔드·세션` |
| [`basic-future-latest`](./basic-future-latest/) · 기초: 최신 비동기 요청만 유지 (useFuture · latest) | 새 비동기 요청이 시작되면 이전 요청을 자동 취소하고 뒤늦게 도착한 낡은 응답·오류를 버려야 할 때 | `#비동기·네트워크·자원` |
| [`basic-future-serial`](./basic-future-serial/) · 기초: 비동기 직렬 대기열 (useFuture · serial) | 여러 비동기 작업을 겹치지 않게 한 번에 하나씩 넣은 순서대로 실행·취소해야 할 때 | `#비동기·네트워크·자원` |
| [`basic-transaction`](./basic-transaction/) · 기초: 원자적 상태 확정과 롤백 (transaction) | 두 개 이상의 상태를 함께 바꿀 때 조건 위반 시 변경 전으로 즉시 되돌리고 확정분만 Undo/Redo할 때 | `#트랜잭션·롤백·실행 취소` |
| [`basic-transaction-atomic`](./basic-transaction-atomic/) · 기초: 반환값으로 이체 확정·되돌리기 (transaction.atomic) | 여러 Model의 동기 응답을 받아 이체 전체의 확정 여부를 정할 때 | `#트랜잭션·롤백·실행 취소` |
| [`basic-machine`](./basic-machine/) · 기초: 규칙 기반 상태기계 (useMachine) | if/switch 분기 대신 패턴 매칭 규칙(rl·crl)으로 상태 전이와 실행 이력(trace)을 다루는 법을 처음 볼 때 | `#상태기계·업무 워크플로우` |
| [`basic-machine-meta`](./basic-machine-meta/) · 기초: 런타임 머신 규칙 교체와 리플렉션 (meta*) | 실행 중인 머신의 규칙을 다른 감독 머신이 실시간으로 추가·삭제·교체하는 메타 리플렉션 기초를 볼 때 | `#논리·제약 해결·언어 구현` `#상태기계·업무 워크플로우` |
| [`basic-inspector`](./basic-inspector/) · 기초: 변경 원인 추적과 Hook 린트 (inspector · eslint) | 상태가 왜 바뀌었는지 인과 이력·Diff·오프라인 재생으로 추적하고 ESLint Hook 검사 규칙을 확인할 때 | `#디버깅·검증·린트` |

## 2. Integrated · 간단한 통합 (20)

| 예제 (`id` · 제목) | 언제 보는가 | 키워드 |
| --- | --- | --- |
| [`counter`](./counter/) · 카운터 | Model 하나를 만들어 Port·Snapshot으로 React 버튼 화면에 연결하는 가장 작은 끝단 흐름을 볼 때 | `#상태와 파생 계산` `#React 화면 연결` |
| [`selection-totals`](./selection-totals/) · Selection 그룹 합과 비율 | 그룹 이동과 필터에 따른 합계·분모 및 실행 경로를 확인할 때 | `#데이터 시각화·D3 조인` `#React 화면 연결` `#상태와 파생 계산` |
| [`selection-lab`](./selection-lab/) · D3 데이터 조인 5종 학습 | D3 대표 시각화 5종(문자·순위·트리·포스 그래프·호라이즌 차트)을 React+useSelection으로 학습할 때 | `#데이터 시각화·D3 조인` `#React 화면 연결` |
| [`selection-observatory`](./selection-observatory/) · 선택 지점 관측소 | 같은 시점의 순위·지역 합계·인접 관계와 선택 지점의 추이를 추적할 때 | `#데이터 시각화·D3 조인` `#React 화면 연결` |
| [`todo-list`](./todo-list/) · 할 일 목록 | 도메인 리듀서와 Presenter Model을 분리하고 헤더·목록·하단 요약 영역별로 필요한 부분만 갱신할 때 | `#상태와 파생 계산` `#React 화면 연결` `#다중 모델 조립·배선` |
| [`team-board`](./team-board/) · 팀 보드 | 팀원·작업·요약처럼 역할이 다른 여러 Model을 Signal·Slot으로 조립하고 변경 시 비동기 저장까지 이을 때 | `#다중 모델 조립·배선` `#React 화면 연결` `#비동기·네트워크·자원` |
| [`grid-rollup`](./grid-rollup/) · 격자 부분 합계 집계 | 2차원 표에서 한 칸만 고쳤을 때 전체 행을 다시 더하지 않고 바뀐 행만 재계산해 상위 그룹 합계로 올릴 때 | `#대규모 배열·고속 계산` `#다중 모델 조립·배선` |
| [`grid-events`](./grid-events/) · 격자 변경 이벤트 배선 | 서로 존재를 모르는 두 격자 Model을 바깥에서 useConnect로 이어 바뀐 행의 차이(delta)만 이벤트로 전달할 때 | `#대규모 배열·고속 계산` `#다중 모델 조립·배선` |
| [`search`](./search/) · 실시간 검색과 이전 요청 취소 | 검색창에 글자를 연속 입력할 때 진행 중인 이전 API 요청을 자동 취소하고 경쟁 조건(race condition)을 없앨 때 | `#비동기·네트워크·자원` `#React 화면 연결` |
| [`upload-queue`](./upload-queue/) · 순차 업로드 대기열 | 여러 파일 업로드를 대기열에 쌓아 한 번에 하나씩 순서대로 보내고 진행 중 항목만 골라 취소할 때 | `#비동기·네트워크·자원` `#React 화면 연결` |
| [`chat`](./chat/) · 실시간 채팅과 WebSocket 수명 | WebSocket 연결 열기·닫기·예기치 않은 서버 끊김(lost) 감지와 재연결 상태를 깔끔하게 관리할 때 | `#비동기·네트워크·자원` `#서버·백엔드·세션` `#React 화면 연결` |
| [`db-session`](./db-session/) · DB 세션과 진행 중 쿼리 정리 | DB 세션 위에서 쿼리가 돌고 있을 때 쿼리 완료 후 안전 종료(close)와 즉시 강제 종료(abort)를 처리할 때 | `#비동기·네트워크·자원` `#서버·백엔드·세션` |
| [`quote-request`](./quote-request/) · 다중 공급자 병렬 견적 비교 | 응답 속도가 다른 여러 공급자 Model에 동시에 요청을 뿌리고 도착하는 순서대로 실시간 최저가를 갱신할 때 | `#비동기·네트워크·자원` `#다중 모델 조립·배선` |
| [`bank-transfer`](./bank-transfer/) · 다중 계좌 원자적 이체 | 출금·입금·수수료 계좌처럼 여러 독립 Model의 잔액을 한 트랜잭션으로 묶어 잔액 부족 시 전체 롤백할 때 | `#트랜잭션·롤백·실행 취소` `#다중 모델 조립·배선` |
| [`library-circulation`](./library-circulation/) · 도서관 대출·반납·예약과 실행 취소 | 도서·회원·예약 대기열에 걸친 연쇄 변경을 한 트랜잭션으로 확정하고 작업 단위로 Undo/Redo를 지원할 때 | `#트랜잭션·롤백·실행 취소` `#다중 모델 조립·배선` |
| [`traffic-light`](./traffic-light/) · 신호등 상태기계 | 순환 상태 전이와 '어떤 색에서든 고장 상태로 즉시 이동'하는 와일드카드 규칙을 유한 상태기계로 짤 때 | `#상태기계·업무 워크플로우` |
| [`turnstile`](./turnstile/) · 개찰구 토큰 상태기계 | 동전 투입과 통과 같은 외부 입력을 토큰 묶음(bag)에 넣고 규칙이 이를 소비하며 잠금·해제를 전환할 때 | `#상태기계·업무 워크플로우` |
| [`vending-machine`](./vending-machine/) · 자판기 동전·재고 규칙 | 동전과 음료 재고를 수량 토큰(multiset)으로 표현해 구매·품절·동전 반환 규칙을 선언적으로 작성할 때 | `#상태기계·업무 워크플로우` |
| [`elevator`](./elevator/) · 엘리베이터 층 선택 전략 | 여러 호출 층 후보 중 조건부 규칙(crl)과 사용자 정의 우선순위(strategy)로 가장 가까운 층부터 이동할 때 | `#상태기계·업무 워크플로우` |
| [`media-player`](./media-player/) · 미디어 플레이어 중첩 상태 | 전원 켜짐(on) 안에 재생·일시정지 하위 상태를 중첩하고 전원 꺼짐 규칙 하나로 하위 상태를 통째로 정리할 때 | `#상태기계·업무 워크플로우` |

## 3. Showcase · 테마별 응용 (23)

| 예제 (`id` · 제목) | 언제 보는가 | 키워드 |
| --- | --- | --- |
| [`mobility-analytics`](./mobility-analytics/) · 도시 이동 분석 대시보드 | 합성 이동 데이터의 필터·집계와 실제 실행 경로를 함께 확인할 때 | `#대규모 배열·고속 계산` `#데이터 시각화·D3 조인` `#React 화면 연결` |
| [`analytics-benchmark`](./analytics-benchmark/) · 도시 이동 분석 엔진 비교 | 합성 이동 데이터의 필터·집계와 실제 실행 경로를 함께 확인할 때 | `#대규모 배열·고속 계산` `#데이터 시각화·D3 조인` `#React 화면 연결` |
| [`api-server`](./api-server/) · 회원 HTTP API 서버 아키텍처 | React 없이 Node.js HTTP 게이트웨이·인증 서비스·저장소를 Model로 조립하고 역순으로 안전 종료할 때 | `#서버·백엔드·세션` `#다중 모델 조립·배선` `#아키텍처·합성·벤치마크` |
| [`reflective-workflow`](./reflective-workflow/) · 런타임 규칙 컴파일 주문 워크플로우 | 운영 중인 주문·결재 파이프라인에 감사·검수 단계를 서버 재시작 없이 정책 명령으로 실시간 삽입·제거할 때 | `#상태기계·업무 워크플로우` `#서버·백엔드·세션` `#논리·제약 해결·언어 구현` |
| [`market-simulation`](./market-simulation/) · 다중 투자자 거래소 시뮬레이션 | 시계·거래소·여러 투자자 Model 그래프를 조립해 시드 기반 결정적 체결 시뮬레이션과 원자적 정산을 돌릴 때 | `#게임·시뮬레이션` `#트랜잭션·롤백·실행 취소` `#다중 모델 조립·배선` `#시간·주기·기한` |
| [`ecs`](./ecs/) · ECS 물리·군집 시뮬레이션 실험실 | 게임·물리처럼 수많은 개체의 컴포넌트 열 배열을 매 프레임 고속 갱신하며 배열 전략과 체크포인트를 비교할 때 | `#게임·시뮬레이션` `#대규모 배열·고속 계산` `#아키텍처·합성·벤치마크` |
| [`ecs-verification`](./ecs-verification/) · 대전략 게임 규모 ECS 검증 부하 | 프로빈스·국가·사단·장비 재고가 생기고 사라지는 대전략 게임 형태의 모델을 Behavon 위에 올려 기준 구현과 매 Tick 대조하고 규모별로 잴 때 | `#게임·시뮬레이션` `#대규모 배열·고속 계산` `#디버깅·검증·린트` |
| [`subject-oriented-editor`](./subject-oriented-editor/) · 주체 지향(SOP) 문서 편집기 합성 | 편집·버전·잠금을 직접 결합하지 않고, 독립 Subject를 합성하는 DocumentPort에서 저장 시 버전 기록과 잠금 차단 정책을 정할 때 | `#아키텍처·합성·벤치마크` `#다중 모델 조립·배선` |
| [`role-oriented-bank`](./role-oriented-bank/) · 역할 지향(ROP) 동적 계좌 컨텍스트 | 계좌와 잔액을 유지하면서 Context에서 저축 역할을 붙였다 떼고 이체 역할의 수명을 작업 단위로 제한할 때 | `#아키텍처·합성·벤치마크` `#트랜잭션·롤백·실행 취소` |
| [`mv-patterns`](./mv-patterns/) · MVP · MVVM · MVA 뷰 아키텍처 대조 | 온도·모드의 도메인 동작을 고정하고 같은 Thermostat 인스턴스에 MVP·MVVM·MVA를 붙여 화면 연결 차이를 비교할 때 | `#아키텍처·합성·벤치마크` `#React 화면 연결` `#다중 모델 조립·배선` |
| [`benchmark`](./benchmark/) · Behavon · Zustand · RTK 실행 경계 벤치마크 | 단순 원시값 갱신부터 부분 배열 집계·트랜잭션·분리 렌더까지 Zustand·Redux Toolkit과 정량 성능을 비교할 때 | `#대규모 배열·고속 계산` `#아키텍처·합성·벤치마크` `#디버깅·검증·린트` |
| [`boolean-simplifier`](./boolean-simplifier/) · 부울 논리식 자동 간소화기 | 논리 대수 법칙을 항 재작성 규칙(rl)으로 적어 복합 논리식을 단계별로 줄이고 적용 법칙을 추적할 때 | `#논리·제약 해결·언어 구현` |
| [`peano-arithmetic`](./peano-arithmetic/) · 페아노 구조적 자연수 산술 | 숫자 기본형 없이 zero와 s(N) 항 구조와 재작성 규칙 네 줄만으로 덧셈·곱셈 계산기를 정의해 볼 때 | `#논리·제약 해결·언어 구현` |
| [`lambda-calculus`](./lambda-calculus/) · 람다 대수 β-축약과 발산 제어 | 타입 없는 람다 항의 변수 포획 방지 치환과 끝나지 않는 식의 최대 단계 제한(rewrite budget)을 구현할 때 | `#논리·제약 해결·언어 구현` |
| [`forward-chaining`](./forward-chaining/) · 전방향 추론(Forward Chaining) 엔진 | 주어진 부모 사실 묶음에서 중복 사실을 만들지 않고 더 이상 새 결론이 안 나올 때(고정점)까지 관계를 추론할 때 | `#논리·제약 해결·언어 구현` |
| [`linear-logic-kitchen`](./linear-logic-kitchen/) · 선형논리 자원 소비 레시피 추론 | 한 번 쓰면 사라지는 재료(선형 자원)와 계속 남는 도구를 구분해 가능한 조합 경로를 규칙으로 탐색할 때 | `#논리·제약 해결·언어 구현` `#상태기계·업무 워크플로우` |
| [`reflective-order`](./reflective-order/) · 정책 머신 기반 실시간 주문 규칙 변경 | 정책 머신이 실행 중인 주문 머신의 환불·배송 가능 규칙을 운영 중 실시간으로 켜고 끄게 만들 때 | `#상태기계·업무 워크플로우` `#논리·제약 해결·언어 구현` |
| [`constraint-story-designer`](./constraint-story-designer/) · 유한 도메인 제약 전파 이야기 설계기 | 인물·장소·결말 후보들 사이의 양립 불가 조건을 아크 일관성(Arc Consistency)으로 자동 가지치기하고 장르 규칙을 바꿀 때 | `#논리·제약 해결·언어 구현` |
| [`rule-compiler`](./rule-compiler/) · 메타 규칙 검증기·역규칙 컴파일러 | 규칙을 뒤집을 때 잃어버린 입력을 복원할 수 있는지 검사하고, 미결정 변수가 없는 역규칙만 대상 머신에 설치할 때 | `#논리·제약 해결·언어 구현` |
| [`reflective-interpreter`](./reflective-interpreter/) · 메타 순환 인터프리터와 Reflective Tower | 규칙과 항을 데이터로 해석해 반복 변수의 구조 비교, 하위 항 적용 경로와 연료 한도를 관찰할 때 | `#논리·제약 해결·언어 구현` |
| [`strategy-language`](./strategy-language/) · 재작성 실행 전략 DSL과 최적화기 | 도메인 규칙과 실행 정책을 분리하고 전략 최적화가 적용 순서·결과·예산 소진 여부를 보존하는지 비교할 때 | `#논리·제약 해결·언어 구현` |
| [`lolli-interpreter`](./lolli-interpreter/) · 선형논리(Lolli) 목표 지향 증명 탐색기 | 선형 함의(-o)·곱(tensor)·선택(with)을 갖춘 Lolli 선형논리 언어를 순수 rl 규칙으로 증명 탐색하고 레시피를 확장할 때 | `#논리·제약 해결·언어 구현` |
| [`lolli-verification`](./lolli-verification/) · 선형논리 해석기 대조 검증(Differential Testing) | 규칙으로 짠 언어 해석기가 정확한지 독립 TypeScript 오라클과 1,020개 질의 및 시드 기반 속성 검사로 교차 검증할 때 | `#논리·제약 해결·언어 구현` `#디버깅·검증·린트` |

<!-- catalog-index:end -->

- 탐색 앱: [demo](./demo/) — 위 62개 전체 사례를 한 React 앱에서 길잡이 홈·다중 키워드 칩·API 검색으로 실행합니다.

## 공통 규칙

- Model과 Port는 모듈 최상위에 정의합니다.
- 바깥에 공개하는 Signal과 snapshot은 `createPort`로 선언하고 `useExport`로 엽니다.
- React 컴포넌트에는 화면 로직만 둡니다. 상태 계산은 Model에 둡니다.
- React 화면을 먼저 내린 뒤 Model을 `dispose()`합니다.
- 각 예제는 같은 디렉터리의 테스트와 뷰 테스트로 동작을 확인합니다.
