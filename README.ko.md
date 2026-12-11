# behavon

[![npm version](https://img.shields.io/npm/v/behavon)](https://www.npmjs.com/package/behavon)
[![CI](https://github.com/behavon/behavon/actions/workflows/ci.yml/badge.svg)](https://github.com/behavon/behavon/actions/workflows/ci.yml)
[![Node >= 24](https://img.shields.io/badge/node-%3E%3D24-339933)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/behavon/behavon/blob/main/LICENSE)

[English](https://github.com/behavon/behavon/blob/main/README.md) | 한국어

Behavon은 **React Hook 문법으로 React 밖의 상태와 동작을 작성**하고, `Signal`·`Slot`·타입이 지정된 `Snapshot` 식별자로 Model 조합과 외부 구독을 표현하는 라이브러리입니다.

- **React 없이 실행**: React 런타임에 의존하지 않으므로 브라우저 UI, Node.js 서버, CLI, 단위 테스트에서 같은 Model을 그대로 실행합니다.
- **화면 트리와 독립된 Model 아키텍처**: 컴포넌트 계층이나 Context 트리에 상태를 종속시키지 않고 도메인 관심사별로 Model을 조립합니다.
- **세밀한 구독 알림**: 바뀐 `Snapshot` 항목을 구독한 소비자에게만 알리므로, 무관한 컴포넌트나 구독자는 깨우지 않습니다.
- **런타임 의존성 0개**: 외부 `dependencies`가 전혀 없으며(`eslint`만 선택적 peer dependency), TypeScript 타입 선언과 ESLint Hook 규칙을 내장합니다.

> **요구 사항 및 상태**: Node.js `>= 24` · ESM 전용(`"type": "module"`) · TypeScript 타입 내장 · 현재 `0.x` 단계(마이너 버전에서 공개 API가 조정될 수 있음).

## 설치

```sh
npm install behavon
```

## 빠른 시작과 핵심 예제

### 1. 첫 Model과 React 연결

Model은 Hook을 호출하고 값을 반환하는 함수입니다. 바깥에 공개할 명령과 스냅샷은 `createPort`로 선언하고 `useExport`로 열며, React 컴포넌트는 `useSyncExternalStore`로 필요한 스냅샷만 구독합니다.

```ts
import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon"

interface CounterPort {
  count: SnapshotRootId<number>
  increment: Signal
}

const counterPort = Behavon.createPort<CounterPort>({
  count: Behavon.SnapshotType(),
  increment: Behavon.SignalType(),
})

const Counter: Model<undefined, number, CounterPort> = () => {
  const countId = Behavon.useExport(counterPort, "count")
  const [count, setCount] = Behavon.useState(0)
  const [, publish] = Behavon.useSnapshot(countId)
  Behavon.useEffect(() => publish(count), [count, publish])

  const increment = Behavon.useCallback(() => setCount(n => n + 1), [setCount])
  Behavon.useSignal(counterPort, "increment", increment)
  Behavon.useExport(counterPort, "increment")
  return count
}
```

```tsx
import { useSyncExternalStore } from "react"

const counter = Behavon.createModel(Counter, undefined)

function CounterButton() {
  const count = useSyncExternalStore(
    Behavon.subscribe(counter.count),
    Behavon.getSnapshot(counter.count),
  )
  return <button onClick={() => counter.increment()}>{count}</button>
}
```

### 2. 비동기 경쟁 조건 제거 (`useFuture`의 `latest`)

새 요청이 시작되면 진행 중이던 이전 실행의 `AbortSignal`을 자동으로 취소하고, 늦게 도착한 응답을 무시합니다.

```ts
import Behavon from "behavon"

function Search(query: string): string {
  const search = Behavon.useFuture(async (text: string, { signal }) => {
    const response = await fetch(`/search?q=${encodeURIComponent(text)}`, { signal })
    return (await response.json()) as readonly string[]
  }, { concurrency: "latest" })
  const result = search.snapshot()

  Behavon.useEffect(() => {
    void search.start(query).catch(() => undefined)
  }, [query, search])

  return result.status === "fulfilled" ? result.value.join(", ") : result.status
}

const search = Behavon.createModel(Search, "behavon")
```

### 3. 원자적 다중 상태 변경과 롤백 (`transaction`)

여러 상태를 잠그고 한 번에 확정하거나 조건 미달·예외 발생 시 원래 상태로 즉시 되돌립니다. 중첩 호출 시 여러 Model에 걸친 변경도 하나의 트랜잭션으로 합류합니다.

```ts
import Behavon, { type Model, type Signal } from "behavon"

const states = Behavon.createId({
  from: Behavon.StateType<number>(),
  to: Behavon.StateType<number>(),
})

interface AccountsPort {
  transfer: Signal<[amount: number]>
}

const accountsPort = Behavon.createPort<AccountsPort>({ transfer: Behavon.SignalType() })

const Accounts: Model<undefined, string, AccountsPort> = () => {
  const [from] = Behavon.useLabelState(states.from, 100)
  const [to] = Behavon.useLabelState(states.to, 0)

  const transfer = Behavon.useCallback((amount: number) => {
    const id = Behavon.createId()
    Behavon.transaction.start(id, [states.from, states.to])
    const enough = Behavon.transaction.run(id, ({ get, set }) => {
      set(states.from, n => n - amount)
      set(states.to, n => n + amount)
      return get(states.from) >= 0
    })
    if (enough) Behavon.transaction.commit(id)
    else Behavon.transaction.rollback(id)
  }, [])
  Behavon.useSignal(accountsPort, "transfer", transfer)
  Behavon.useExport(accountsPort, "transfer")

  return `${from} / ${to}`
}

const accounts = Behavon.createModel(Accounts, undefined)
accounts.transfer(30)  // 결과값: "70 / 30"
accounts.transfer(100) // 잔액 부족으로 롤백 -> 그대로 "70 / 30"
```

### 4. 서로를 모르는 두 Model 연결 (`useConnect`)

발신 Model의 `Signal`과 수신 Model의 `Slot`을 바깥 조립 Model에서 타입 안전하게 배선합니다. 어느 한쪽이 종료되면 연결도 자동으로 정리됩니다.

```ts
import Behavon, { type Model, type Signal, type Slot } from "behavon"

interface SourcePort { tick: Signal; pulse: Signal<[step: number]> }
interface SinkPort { onPulse: Slot<[step: number]> }

const sourcePort = Behavon.createPort<SourcePort>({ tick: Behavon.SignalType(), pulse: Behavon.SignalType() })
const sinkPort = Behavon.createPort<SinkPort>({ onPulse: Behavon.SlotType() })

const Source: Model<undefined, number, SourcePort> = () => {
  const [step, setStep] = Behavon.useState(0)
  const pulseBody = Behavon.useCallback((_n: number) => undefined, [])
  const pulse = Behavon.useSignal(sourcePort, "pulse", pulseBody)
  Behavon.useExport(sourcePort, "pulse")
  const tick = Behavon.useCallback(() => setStep(n => n + 1), [setStep])
  Behavon.useSignal(sourcePort, "tick", tick)
  Behavon.useExport(sourcePort, "tick")
  Behavon.useEffect(() => { if (step > 0) pulse(step) }, [pulse, step])
  return step
}

const Sink: Model<undefined, number, SinkPort> = () => {
  const [last, setLast] = Behavon.useState(0)
  const onPulse = Behavon.useCallback((step: number) => setLast(step), [setLast])
  Behavon.useSlot(sinkPort, "onPulse", onPulse)
  return last
}

const source = Behavon.createModel(Source, undefined)
const sink = Behavon.createModel(Sink, undefined)

function Wiring(): undefined {
  const src = Behavon.usePort(source)
  const dst = Behavon.usePort(sink)
  Behavon.useConnect(src.pulse, dst.onPulse)
  return undefined
}

const wiring = Behavon.createModel(Wiring, undefined)
source.tick() // source 재평가 후 pulse(1) -> sink의 last가 1로 갱신
```

## 기능 지도

| 영역 | 주요 API | 한 줄 설명 |
| --- | --- | --- |
| 상태와 파생 | [`useState`](./docs/ko/api/useState.md), [`useReducer`](./docs/ko/api/useReducer.md), [`useMemo`](./docs/ko/api/useMemo.md), [`useCallback`](./docs/ko/api/useCallback.md), [`useEffect`](./docs/ko/api/useEffect.md), [`useMutable`](./docs/ko/api/useMutable.md), [`useSelection`](./docs/ko/api/useSelection.md) | React Hook과 동일한 상태·메모이제이션·부수효과 규칙을 독립 Model에서 실행 |
| 대규모 배열 부분 갱신 | [`useArrayState`](./docs/ko/api/useArrayState.md) | 다차원 배열·TypedArray의 경로별 부분 변경과 `dirty` 변경 경로 추적(`setAt.unsafe` 제자리 갱신 지원) |
| Model 조합과 배선 | [`createModel`](./docs/ko/api/createModel.md), [`createPort`](./docs/ko/api/createPort.md), [`useModel`](./docs/ko/api/useModel.md), [`usePort`](./docs/ko/api/usePort.md), [`useSignal`](./docs/ko/api/useSignal.md), [`useSlot`](./docs/ko/api/useSlot.md), [`useConnect`](./docs/ko/api/useConnect.md), [`useListen`](./docs/ko/api/useListen.md), [`useExport`](./docs/ko/api/useExport.md) | 명시적 공개 인터페이스(Port)와 `Signal → Slot` 이벤트 배선으로 독립 Model들을 조합 |
| 외부 구독과 뷰 연결 | [`useSnapshot`](./docs/ko/api/useSnapshot.md), [`subscribe` / `getSnapshot`](./docs/ko/api/subscribe.md), [`useSyncExternalStore`](./docs/ko/api/useSyncExternalStore.md) | 변경된 `Snapshot` 식별자의 구독자에게만 알리고 외부 저장소를 Model 안으로 구독 |
| 비동기와 자원 수명 | [`useFuture`](./docs/ko/api/useFuture.md), [`createResource` / `useResource`](./docs/ko/api/useResource.md) | `latest`/`serial` 동시성 제어·자동 취소와 WebSocket/DB 세션 등 외부 자원의 열기·닫기 수명 관리 |
| 규칙 판단 | [`createRules` · `Fact` · `useRules`](./docs/ko/api/useRules.md) | 이벤트 기록과 판단 |
| 시간 Model | [Heartbeat · Deadline](./docs/ko/api/time.md) | `behavon/time` |
| 일관성과 되돌리기 | [`useLabelState` / `transaction`](./docs/ko/api/transaction.md) | 하나 이상의 Model에 걸친 동기 상태 잠금·원자적 확정(`commit`) 및 복구(`rollback`) |
| 규칙 재작성 머신 | [`createMachine` / `useMachine`](./docs/ko/api/useMachine.md) | 패턴 매칭과 재작성 규칙(`rl`/`crl`) 기반의 유한 상태기계·제약 전파·반사적 규칙 실행([가이드](./docs/ko/machines.md)) |
| 정적 규칙 검사 | [`behavon/eslint`](./docs/ko/lint.md) | Hook 호출 순서, 의존성 배열 완결성, 평가 순수성, 정적 Model 정의를 빌드 전에 검증 |

## 언제 맞고 언제 안 맞는지

아래 비교는 2026년 기준 Zustand 5.x, Redux Toolkit 2.x, XState 5.x의 일반적 사용 모델을 기준으로 합니다.

| 상황 | 권장 선택 |
| --- | --- |
| 여러 도메인 Model의 독립 조합, 명시적 `Signal → Slot` 배선, 다중 Model 원자적 롤백(`transaction`), 비동기 취소·자원 수명(`useFuture`·`useResource`), 대규모 격자/배열 `dirty` 추적, 규칙 기반 상태기계(`useMachine`), React 밖(서버·테스트) 동일 실행 | **Behavon이 잘 맞습니다.** React Hook 멘탈 모델 하나로 상태·비동기·트랜잭션·머신을 일관되게 다룹니다. |
| 몇 개의 UI 공유 값만 최소 보일러플레이트로 즉시 읽고 쓰는 단순 클라이언트 스토어 | **Zustand** 같은 경량 단일 스토어가 더 간결합니다. |
| 단일 전역 상태 트리와 액션 로그 직렬화·리듀서 미들웨어 생태계가 중심인 앱 | **Redux Toolkit**이 익숙한 표준 경로를 제공합니다. |
| Statecharts 표준(SCXML)·시각적 차트 편집기 중심의 액터 워크플로우가 유일한 관심사인 경우 | **XState**가 전용 도구 체인을 제공합니다(항 재작성·동적 규칙 합성이 필요하면 Behavon `useMachine`이 유리합니다). |
| React 없이 동기 원시값 하나를 초당 수십만 번 단순 대입하는 마이크로 루프 | Model 재평가·배칭 파이프라인을 거치기보다 일반 변수·`useMutable` 또는 경량 원시 셀이 적합합니다. |

## 예제 쇼케이스

[`examples/`](./examples/ko/README.md)에는 공개 API만으로 작성되어 타입 검사·린트·실행 테스트를 통과하는 61개 예제(기능별 기초 `Basic` 22 · 간단한 통합 `Integrated` 18 · 테마별 응용 `Showcase` 21)가 한·영으로 준비되어 있습니다(`cd examples && npm run demo:ko`로 브라우저에서 분류·API 검색과 함께 바로 실행).

- **[api-server](./examples/ko/api-server/)**: React 없이 Node HTTP 요청을 `Signal`로 받아 서비스·저장소 Model 그래프로 처리하고 안전하게 종료합니다.
- **[bank-transfer](./examples/ko/bank-transfer/) & [library-circulation](./examples/ko/library-circulation/)**: 여러 계좌·대출 Model에 걸친 연쇄 `transaction` 원자적 롤백과 작업 단위 Undo/Redo 이력을 구현합니다.
- **[market-simulation](./examples/ko/market-simulation/) & [ecs](./examples/ko/ecs/)**: 대규모 Model 그래프의 결정적 시뮬레이션과 `useArrayState` 기반 개체·컴포넌트·시스템(ECS) 갱신 전략을 다룹니다.
- **[grid-rollup](./examples/ko/grid-rollup/) & [grid-events](./examples/ko/grid-events/)**: 대규모 2차원 격자에서 바뀐 행만 부분 합산하고 바깥 Model이 `useConnect`로 두 격자 Model을 연결합니다.
- **[mv-patterns](./examples/ko/mv-patterns/)**: 코드 한 줄 바꾸지 않은 동일한 도메인 Model(`Thermostat`) 하나에 MVP·MVVM·MVA 뷰 패턴을 동시에 붙여 비교합니다.
- **[lolli-interpreter](./examples/ko/lolli-interpreter/) & [reflective-workflow](./examples/ko/reflective-workflow/)**: `useMachine` 재작성 규칙만으로 선형논리 증명 탐색기와 실행 중 전이 규칙을 교체하는 반사적 워크플로우를 구현합니다.

## DevTools

실시간 Model 관계 그래프, 역방향/순방향 인과 추적, 전후 상태 Diff, 이상 현상(`evaluation-storm`, `stalled-future` 등) 및 단계별 성능 진단을 제공하는 웹 UI([`behavon-devtools-ui`](./packages/devtools-ui/README.ko.md)), MCP 서버([`behavon-devtools-mcp`](./packages/devtools-mcp/README.ko.md)), Tauri v2 데스크톱 앱([`behavon-devtools-app`](./packages/devtools-app/README.ko.md))이 함께 제공됩니다.

```ts
// 개발 환경에서만 동적 import하면 운영 번들(dist/prod/)에서 inspector 코드가 완전히 빠집니다.
async function setupDevTools() {
  const { connectInspectionBridge } = await import("behavon/inspector")
  connectInspectionBridge({
    uiHostUrl: "ws://127.0.0.1:9229/?token=my-dev-token",
    mcpHostUrl: "ws://127.0.0.1:9228/?token=my-dev-token",
    sessionLabel: "my-app",
  })
}
void setupDevTools
```

운영 빌드 자동 비활성화 조건, 민감한 값 마스킹(`captureValues`), 포트·토큰·양자내성암호(PQC v2) 원격 피어 연동, 버전 일치 및 Node.js 24 호스트 요구 사항은 [`behavon/inspector` 문서](./docs/ko/api/inspector.md)에 모두 정리되어 있습니다.

## AI 에이전트 연동 (`MCP` · `llms.txt` · `SKILL.md`)

Behavon은 AI 코딩 에이전트가 추측 없이 코드를 작성하고 실행 중인 앱을 직접 진단할 수 있도록 설계되어 있습니다.

- **실시간 런타임 MCP 디버깅**: [`behavon-devtools-mcp`](./packages/devtools-mcp/README.ko.md)를 띄우면 에이전트가 실행 중인 앱의 Model 상태 조회, 인과 역추적(`trace_causality`), 이상 현상(`get_anomalies`), 미완료 작업(`get_pending_operations`), 실패 맥락 브리프(`get_failure_context`), 성능 프로파일(`get_performance_profile`)을 직접 호출해 원인을 찾습니다.
- **패키지 내장 에이전트 문서와 스킬**: 저장소와 배포되는 npm 패키지(`node_modules/behavon/`) 안에 [`llms.txt`](./llms.txt), 전체 영문 매뉴얼 합본인 [`llms-full.txt`](./llms-full.txt), 그리고 두 개의 에이전트 스킬([`skills/behavon-authoring/SKILL.md`](./skills/behavon-authoring/SKILL.md), [`skills/behavon-debugging/SKILL.md`](./skills/behavon-debugging/SKILL.md))이 함께 들어 있으며 `npm test`마다 최신 문서와의 일치 여부를 자동 검증합니다.

## 문서

- [시작하기](./docs/ko/getting-started.md) · [주요 개념](./docs/ko/core-concepts.md) · [스케줄링](./docs/ko/scheduling.md) · [수명주기](./docs/ko/lifecycle.md) · [머신 가이드](./docs/ko/machines.md) · [Lint 설정](./docs/ko/lint.md)
- [전체 목차와 API 레퍼런스](./docs/ko/README.md)
- [사용 사례별 예제 모음](./examples/ko/README.md)
- 에세이:
  - [React Hooks에서 내가 발견한 것, 그리고 Behavon을 만든 이유](./docs/essays/why-i-built-behavon.ko.md)
  - [useModel이 소유 관계가 아닌 이유](./docs/essays/why-usemodel-is-not-ownership.ko.md)
  - [Model의 구조를 View의 구조에 종속시키지 마라](./docs/essays/why-model-architecture-should-be-independent-of-view-hierarchy.ko.md)

## 개발 명령

```sh
npm install
npm run typecheck
npm test
npm run test:all
npm run build
npm run pack:check
npm run verify:pack
```

- `npm run docs:agents`는 `llms.txt`, `llms-full.txt`, `skills/*/SKILL.md`의 예제를 `docs/en/`에서 다시 만듭니다. `npm test`는 먼저 이것들이 최신인지 확인합니다.
- `npm run docs:repomix`는 영문 README, `docs/en/`, 스킬, 공개 진입점으로 `repomix-output.xml`을 다시 만듭니다. `npm run docs:agents` 다음에 실행하세요. `npm test`가 최신인지 확인합니다.
- `npm test`는 문서 및 루트 README 예제 추출, typecheck, Hook lint, lint 규칙 계약, runtime 테스트(문서·README 예제 실행 및 한·영 구조 대조 포함), 패키지 타입 테스트를 실행합니다.
- `npm run test:all`은 버전과 의존 파일의 Git 추적 여부, 코어, 실행 스크립트, QA, 예제, 세 DevTools 패키지(Rust 포함), 배포 패키지(`verify:pack`)를 순서대로 검사합니다.
- `npm run check:tracked`는 Git에 등록된 모든 TS·JS 파일에서 상대 경로 문자열을 쓰는 정적 import, 재수출, 동적 import와 타입 import를 검사하고, `package.json` scripts가 실행하는 파일과 루트 `exports`의 `src/` 진입점도 확인합니다. 변수나 계산식으로 만든 경로는 제외합니다.
- `npm run test:scripts`는 라이브러리를 빌드한 뒤 `npm run verify:scripts`로 추적 검사, Vitest 실행기, 빌드 모드 오류 처리와 성능 측정 실행기를 검사합니다. `npm run test:qa`는 개발 모드를 끄고 Inspector를 켠 상태에서 선별한 코어 테스트를 실행합니다. 단독 실행 전 `npm run build:lib`로 빌드 결과를 갱신하세요.
- `npm run test:docs`는 `docs/ko/`와 `README.ko.md`의 예제를 추출해 typecheck·lint·실행 테스트를 하고, 영문판(`docs/en/`, `README.md`)이 같은 구조와 같은 예제 코드를 갖는지 확인합니다.
- API 페이지의 실행 코드는 한국어판에서 `## 예제`로 시작하는 절에 넣고 [문서 테스트](./tests/docs/examples.test.ts)에 해당 동작을 추가하세요. 영문 문서를 수정한 뒤 `npm run docs:agents`로 에이전트 문서를 갱신하거나 `npm run docs:agents:check`로 파일을 쓰지 않고 확인할 수 있습니다.
- Hook 규칙은 `npm run check:hooks`로 검사합니다. `npm run test:types:package`는 새로 빌드한 패키지의 소비자 타입을 검사합니다. `npm run test:watch`는 예제 추출과 `dist/` 빌드를 생략하고 Vitest를 시작합니다.
- `npm run build`는 `dist/`(`default`·`prod`·`dev`·`qa` 조건별 빌드)와 TypeScript declaration을 만듭니다.
- JS 소스맵은 기본·dev·qa 빌드에 포함됩니다. prod와 DevTools UI·Desktop 프런트엔드는 제외합니다.
- `npm run pack:check`는 publish 파일 목록을 확인하고, `npm run verify:pack`은 세 패키지의 tarball·빌드 export·UI/MCP CLI bin을 종단 검증합니다.

## 라이선스

[MIT](./LICENSE)

## 유지보수 정책

이 프로젝트는 개인 여가 시간에 유지보수하고 있습니다.
이슈와 PR은 환영하지만, 정해진 응답 시간이나 수정 일정을 보장하지 않습니다.
모든 기능 요청이 수용되는 것은 아니며, 프로젝트의 방향과 유지보수 가능성을 기준으로 결정합니다.
