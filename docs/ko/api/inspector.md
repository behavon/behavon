# `behavon/inspector`

실행 중인 Behavon의 Model·Hook·Signal·Transaction 활동을 기록하고, 그 기록을 DevTools 호스트(`behavon-devtools-ui`, `behavon-devtools-mcp`)에 보여 줍니다. 개발 및 명시적으로 선택한 QA 빌드에서 실시간으로 사용할 수 있습니다.

```ts
import {
  createInspectionCollector,
  createOfflineInspectionCollector,
  connectInspectionBridge,
} from "behavon/inspector"

function createInspectionCollector(options?: {
  inspector?: RuntimeInspector
  autoConnect?: boolean
  appVersion?: string
  appCommit?: string
  maxEvents?: number
  maxDisposedModels?: number
  filter?: (event: InspectionEvent) => boolean
  captureValues?: boolean | InspectionSerializeOptions | ((value: unknown, context: InspectionValueCaptureContext) => unknown)
  trackDisposedAccess?: boolean
}): InspectionCollector

function connectInspectionBridge(options?: {
  mcpHostUrl?: string
  uiHostUrl?: string
  collector?: InspectionCollector
  collectorOptions?: InspectionCollectorOptions
  recordingMode?: "manual" | "on-connect"
  allowPeerControl?: boolean
  runtimeId?: string
  sessionLabel?: string
  viewDefaults?: {
    watch?: readonly { model: string | Model; path: string }[]
    watchSignal?: { model: string | Model; signal: string }
  }
  reconnect?: boolean
  reconnectIntervalMs?: number
  allowDispatch?: boolean
  createSocket?: (url: string) => InspectionBridgeSocket
}): InspectionBridgeClient

function createOfflineInspectionCollector(session: ExportedInspectionSession): InspectionCollector

type InspectionSerializeOptions = {
  maxDepth?: number
  maxEntries?: number
  maxStringLength?: number
  mask?: (key: string | number | undefined, value: unknown) => unknown
}
```

네 패키지의 역할은 다음과 같습니다.

| 패키지 | 하는 일 | 실행 위치 |
| --- | --- | --- |
| `behavon/inspector` | 활동을 기록하는 collector와, 기록을 호스트에 보여 주는 bridge | Behavon과 같은 프로세스 |
| [`behavon-devtools-ui`](../../../packages/devtools-ui/README.ko.md) | 웹 인스펙터 화면과 bridge 호스트 | 따로 띄운 Node.js 프로세스 |
| [`behavon-devtools-mcp`](../../../packages/devtools-mcp/README.ko.md) | AI 에이전트가 기록을 조회하는 MCP 서버(기본 Streamable HTTP `/mcp`, `--stdio` opt-in)와 bridge 호스트 | 따로 띄운 Node.js 프로세스(`npx behavon-devtools-mcp`) 또는 `--stdio` |
| [`behavon-devtools-app`](../../../packages/devtools-app/README.ko.md) | UI와 로컬 UI·MCP 이중 사이드카를 묶은 Tauri v2 데스크톱 앱 | 독립 실행 파일(Windows·macOS·Linux) |

## QA 빌드

QA 전용 빌드에만 `behavon-qa` 조건을 명시하세요. 이 조건이 `production`과 `development`보다 우선합니다. Node에서는 `node --conditions=behavon-qa app.mjs`를 사용합니다. Vite의 QA 전용 설정에서는 `resolve.conditions`에 `"behavon-qa"`를 추가하고 기존 조건도 유지하세요. 코어와 Inspector 모두 기존 import를 사용합니다. 운영 환경의 `import.meta.env.DEV`는 거짓이므로 QA 전용 진입점에서 직접 연결하세요.

개발 경고는 끄고 호스트·피어 도우미를 포함한 Inspector 전체를 제공합니다. 연결만으로 기록하지 않습니다. 기록 시작 시 Include Event Values가 기본으로 켜지며 해제할 수 있습니다. 버전과 커밋은 `collectorOptions.appVersion`과 `collectorOptions.appCommit`에 공개 가능한 값만 지정하세요. 세션 상태와 내보내기의 `build`에서 확인합니다. 일반 운영 배포에는 QA 조건을 넣지 마세요.

## 운영 빌드에서

`behavon`은 `package.json`의 `exports` 조건(`"behavon-qa"` / `"production"` / `"development"` / `"default"`)으로 운영·개발·기본 번들을 나눠 제공합니다.

- **Vite 운영 빌드·webpack `mode: "production"`**: `"production"` 조건(`dist/prod/`)이 자동 선택되어 개발 경고·inspector 훅 코드와 문자열이 번들에서 완전히 제거됩니다.
- **esbuild·Rollup**: 기본 조건에 `"production"`이 포함되지 않아 `"default"`(`dist/`)를 사용합니다. `process.env.NODE_ENV`를 `"production"`으로 치환하면 실행 시점에는 꺼지며, 개발 문자열까지 완전히 제거하려면 번들러에 `"production"` 조건을 함께 넘기세요.
  - esbuild: `--conditions=production` (Node 대상이면 `--define:process.env.NODE_ENV='"production"'` 병행)
  - Rollup: `@rollup/plugin-node-resolve`에 `exportConditions: ["production"]` 지정(또는 `@rollup/plugin-replace`로 `process.env.NODE_ENV` 치환)
- **Node.js·번들러 없는 브라우저**: `"default"` 빌드는 모듈 로드 시점 한 번 `process.env.NODE_ENV`를 읽습니다. `"production"`이면 꺼지고, `process` 전역이 없는 브라우저·Edge 등에서는 오류 없이 개발 모드로 켜집니다(`import` 이후 `process.env.NODE_ENV`를 바꿔도 반영되지 않습니다). Node에서 `node --conditions=production`을 쓰면 `"production"` 빌드를 직접 선택합니다.

운영 진입점 또는 `NODE_ENV=production`인 기본 진입점일 때는 다음과 같습니다.

- 런타임이 활동을 내보내지 않으므로 collector는 아무것도 기록하지 않습니다. `runtimeInspector.enabled`는 `false`입니다.
- `connectInspectionBridge`는 소켓을 열지 않습니다. 직접 만든 collector도 연결하지 않습니다.
- 오프라인 재생(`createOfflineInspectionCollector`)과 `serializeInspectionValue`는 그대로 동작합니다.

```js
import { nodeResolve } from "@rollup/plugin-node-resolve"
import replace from "@rollup/plugin-replace"

export default {
  plugins: [
    nodeResolve({ exportConditions: ["production"] }),
    replace({ preventAssignment: true, "process.env.NODE_ENV": JSON.stringify("production") }),
  ],
}
```

inspector 코드 자체를 운영 번들에서 빼려면 개발 환경에서만 불러오세요.

```ts
if (import.meta.env.DEV) {
  const { connectInspectionBridge } = await import("behavon/inspector")
  connectInspectionBridge({
    uiHostUrl: "ws://127.0.0.1:9229/?token=my-dev-token",
    mcpHostUrl: "ws://127.0.0.1:9228/?token=my-dev-token",
    sessionLabel: "my-app",
  })
}
```

## collector

`createInspectionCollector`는 런타임의 활동을 이벤트로 받아 메모리에 쌓습니다.

| 옵션 | 뜻 | 기본값 |
| --- | --- | --- |
| `inspector` | 활동을 받을 곳 | `runtimeInspector`(이 Behavon 런타임) |
| `autoConnect` | 만들자마자 기록을 시작할지 | `true` |
| `appVersion` | 세션 상태와 내보내기 `build.appVersion`에 기록할 공개 가능한 앱 버전 문자열(최대 128자) | 없음 |
| `appCommit` | 세션 상태와 내보내기 `build.appCommit`에 기록할 공개 가능한 앱 커밋 식별자(최대 128자) | 없음 |
| `maxEvents` | 보관할 이벤트 수. 넘으면 오래된 것부터 버립니다. `1..100000` 정수가 아니면 `RangeError` | `2000` |
| `maxDisposedModels` | 기록을 남겨 둘 종료된 Model 수. 0 이상의 정수가 아니면 `RangeError` | `200` |
| `filter` | `false`를 돌려주거나 예외를 던진 이벤트는 보관하지 않습니다 | 없음 |
| `captureValues` | 이벤트와 상세 조회에 담을 값을 어떻게 다룰지. [값 감추기](#값-감추기) 참고 | 직렬화해서 담음 |
| `trackDisposedAccess` | 실험 기능. 종료 중이거나 종료된 Model의 상태 변경자 호출을 `disposed-access` 이벤트로 기록할지 | `false` |

버린 이벤트는 `getDrops()`에 범위로 남습니다. `kind`는 넘쳐서 버린 `"evicted"`, 멈춘 동안 버린 `"paused"`, `filter`가 버린(예외를 던진 경우 포함) `"filtered"`입니다.

| 멤버 | 하는 일 |
| --- | --- |
| `connect()` / `disconnect()` | 기록을 시작하거나 끝냅니다. `connected`로 상태를 읽습니다. |
| `pause()` / `resume()` | 연결은 둔 채 기록을 멈추거나 다시 시작합니다. `paused`로 상태를 읽습니다. |
| `clear()` | 쌓은 기록을 지웁니다. |
| `getModels({ includeDisposed })`, `getModel(id)`, `getRecordedModel(id)` | Model 목록, 살아 있는 Model의 상세, 종료된 Model의 기록 |
| `getEvents(filter?)`, `getDrops()`, `getRecordingIntervals()` | 이벤트, 버린 범위, 버퍼에 이벤트가 남아 있는 구독 기록 구간 |
| `getRelationshipGraph(modelId?)` | Model 사이의 관계(`useModel`, `usePort`, `useConnect`, `useListen`, `useRules` 입력, snapshot, 외부 저장소) |
| `getCausalityNode(id)`, `traceBackward(id)`, `traceForward(id)` | 어떤 작업이 왜 일어났는지, 무엇을 일으켰는지 |
| `getEvaluationHistory`, `getSignalHistory`, `getTransactionHistory` | 평가, Signal 호출, Transaction의 이력(모두 선택 `{ fromSequence?, toSequence? }` 범위 지원) |
| `getDiagnosticsSummary(options?)` | 전체 버퍼 기준 성능·이상 요약(느린/낭비/오류/재시도 Model, 중복 활성 연결, 중첩 포함 Signal 빈도) |
| `getFailureContext(options?)`, `getPerformanceProfile(options?)` | 실험 기능. 실패 하나와 그 맥락, 단계별 시간. [실패 맥락과 성능 프로파일](#실패-맥락과-성능-프로파일실험) 참고 |
| `getAnomalies(options?)`, `getPendingOperations(options?)` | 실험 기능. 중복을 묶은 이상 현상과 끝나지 않은 비동기 작업. [이상 현상과 미완료 작업](#이상-현상과-미완료-작업실험) 참고 |
| `startLongTermStats(options?)`, `stopLongTermStats()`, `resetLongTermStats()`, `getLongTermStatsStatus()`, `getLongTermStats(options?)` | 실험 기능. 장기 누적 실행 분포·IO 대기·관리 대상 누수 추세 제어 및 조회 |
| `getConfig()`, `setConfig({ maxEvents?, maxDepth?, trackDisposedAccess? })` | 런타임 링 버퍼 크기(`1..100000`)·직렬화 깊이(`1..32`)·종료 후 접근 추적 조회/변경(오프라인 collector 거부, `captureValues: false`·`mask` 보존) |
| `getHookSites(id)` | Model의 Hook별 호출 스택 또는 해석된 변수 이름(`ModelHookSites`)을 돌려줍니다. 브리지 능력은 `hook-sites-v1`이며 `getHookSites` 조회로 노출됩니다. 종료 후 위치 정보는 종료 Model의 보관 수명(`maxDisposedModels`)을 따릅니다. 보관 0·일시정지·필터·연결 해제 중 종료는 남기지 않으며, 재연결해도 복원하지 않습니다. |
| `exportSession()` | 기록을 파일로 저장할 수 있는 값으로 내보냅니다. [오프라인 형식](#오프라인-형식) 참고 |

`useListen`의 연결은 `listener`, `useRules` 입력의 연결은 `rule-input` 관계로 나옵니다. `null`로 끊은 입력에는 관계가 없습니다. `useRules`는 Model 상세에 `rules` Hook으로 나오며 연결된 Signal, 규칙별 Fact, 판단, 시계를 담습니다. take와 window의 항목에는 Signal의 첫 인수만 담깁니다.

Listener 호출은 `listener-delivered`, `listener-returned`, `listener-thrown` 이벤트로 남습니다. 규칙은 Fact 적재를 `rule-facts-loaded`, `ask`를 `rule-asked`, `decide`를 `rule-decided`, Signal이나 시계 교체를 `rule-bindings-changed`로 남깁니다. `getSignalHistory`의 `deliveries`는 각 전달을 `kind`(`"slot"`이나 `"listener"`)로 구분합니다. 이 자료를 내보내는 bridge는 `hello.capabilities`에 `rules-v1`을 알립니다.

## 값 감추기

기본으로 collector는 Hook 상태, Input, Output, action 같은 값을 직렬화해서 담고, bridge는 그 값을 호스트로 보냅니다. 민감한 값은 `captureValues`로 가립니다.

| `captureValues` | 동작 |
| --- | --- |
| 주지 않음, `true` | 기본 한도로 직렬화합니다. 깊이 6, 항목 100개, 문자열 4096자를 넘는 부분은 잘라 표시합니다. |
| 객체 | 그 한도로 직렬화합니다. `mask(key, value)`는 값마다(객체의 속성마다) 불리고, 돌려준 값이 대신 담깁니다. |
| 함수 | 값마다 `(value, context)`로 불리고, 돌려준 값이 대신 담깁니다. `context`는 `{ maxDepth, serialize }`를 제공하므로 특정 값만 커스텀 처리하고 나머지는 현재 깊이 한도의 내장 직렬화에 위임할 수 있습니다. 같은 프로세스 안에서 직렬화하지 않은 원본이 필요하면 `(value) => value`를 넘깁니다. |
| `false` | 사용자 값을 담지 않고 `{ __behavonInspect__: "Omitted" }`로 대체합니다. 이벤트·`inspectModel`·`exportSession()` 모두에 적용됩니다. |

적용되는 곳:

- collector가 담는 이벤트의 값: Model의 처음 Input, 평가의 Input·Output, 확정된 Input·Output, state·Input 변경 요청의 값, Signal·Slot·Listener의 인수, 규칙의 `ask`·`decide` 인수와 결과, 오류, snapshot 값, Transaction의 이전·다음 값, `useFuture`·`useResource` 전환의 값, action, 외부 연산의 데이터.
- 호스트가 Model 상세를 조회할 때(`inspectModel`)의 Input, Output, Hook 값(규칙의 Fact 값과 fold 상태 포함), snapshot 값.
- `exportSession()`이 담는 살아 있는 Model의 상세.
- 호스트가 살아 있는 값을 펼칠 때(`inspectObject`)의 항목 값과 실행한 getter의 결과.
- 호스트가 요청한 Signal 호출(`dispatchSignal`)이 실패했을 때 돌려주는 오류.

Model과 Hook의 이름, Hook 호출 위치와 스크립트 주소, Signal 이름, 규칙·Fact·판단 이름, id, 시각 같은 구조 정보는 가리지 않습니다. collector가 모르는 종류의 이벤트는 값이 없는 공통 필드만 남깁니다. `devtools-ui`에서 내보낸 세션 JSON(`ExportedInspectionSession.hookNames`)에는 해석된 Hook 변수 이름만 들어가며 로컬 파일 경로와 호출 스택은 저장되지 않습니다.

데스크톱 Devtools가 라이브 세션에서 `getHookSites`를 조회하면 UI 서버는 호출 스택과 소스맵에서 확인한 위치를 `locations`에 Hook 순서로 돌려줍니다. 각 위치에는 파일과 1부터 시작하는 줄·칸이 있습니다. 웹앱 경로는 `origin`에 연결된 프로젝트 폴더를 기준으로 합니다. 위치를 찾지 못한 슬롯은 `null`입니다. 값 가리기는 경로에 포함된 사용자 이름을 가리지 않습니다.

첫 Model 생성이 실패해 일부 Hook 위치만 기록돼도 같은 함수의 다음 정상 생성에서 누락 위치를 보충합니다. 복합 Hook의 내부 슬롯은 별도 호출 위치 대신 `null`로 표시될 수 있습니다. 오프라인 세션의 `hookNames`는 기록된 변수 이름을 그대로 유지합니다.

Causality UI는 최근 이벤트 400건 밖의 연산도 그래프 노드·이벤트·원인에서 참조한 Hook 이름을 우선 조회합니다. 라이브·오프라인 모두 세션/runtime 캐시를 유지하며 스냅샷당 캐시에 없는 Model을 최대 32개 조회합니다. 한도를 넘거나 이름이 보존되지 않은 Model은 Hook 번호만 표시될 수 있습니다.

읽는 도중 예외가 난 값(Proxy 트랩이나 접근자가 던진 값)과 collector의 `mask`·`captureValues` 함수가 예외를 던진 값은 `{ __behavonInspect__: "Unreadable" }`로 기록되고, 그 주변의 값은 그대로 직렬화됩니다. Map·Set·Date·RegExp는 내장 동작으로 읽으므로 서브클래스가 재정의한 메서드와 접근자가 실행되지 않고, Error의 `name`·`message`가 접근자이면 그 필드는 기본값(`"Error"`, `""`)이 되며 `stack`은 담기지 않습니다. `__behavonInspect__`와 `__behavonTruncatedKeys__`는 직렬화 형식이 쓰는 이름이라 같은 이름의 사용자 키는 표시로 읽힙니다. 객체 자신의 `__proto__` 키는 값이 기록되지 않고 보이지 않는 키 수(`__behavonTruncatedKeys__`)에 들어갑니다.

TypedArray(`useArrayState`의 TypedArray 상태 포함)는 `{ __behavonInspect__: "TypedArray", type, length, items, truncated? }`(`InspectionTypedArrayValue`)로 직렬화됩니다. `type`은 `"Float32Array"` 같은 원소 타입, `length`는 뷰 전체 길이, `items`는 앞에서부터 항목 한도만큼의 원소입니다. 뷰의 색인만 읽으므로 하위 뷰 바깥의 버퍼 내용은 담기지 않습니다. 원소가 잘렸으면 `truncated: true`이고, 깊이 한도에 걸리면 `items` 없이 `type`·`length`만 담깁니다. `diffInspectionValues`와 `lookupInspectionPath`는 `items`의 원소를 `path[index]`로 다룹니다.

### 정체성 번호(`objectIds`)와 살아 있는 값 펼침(`inspectObject`)

- 기본 직렬화 모드에서 이벤트와 `inspectModel` 결과에는 `objectIds`(경로→`WeakMap` 기반 번호 맵)가 함께 담깁니다. 같은 런타임(`runtimeId`) 안에서 두 기록의 값이 같은 객체·배열·함수인지 비교할 수 있고, `mask`로 치환된 값이나 `captureValues: false`에는 번호가 붙지 않습니다.
- 라이브 세션에서는 이 `objectId`를 핸들로 삼아 `inspectObject`(MCP `inspect_object_handle`, DevTools UI `#id` 클릭)로 **현재 시점의 살아 있는 상태**를 페이지네이션(`offset`/`limit`, 깊이 1)해 펼쳐 볼 수 있습니다.
- 일반 객체의 기본 조회는 문자열 키를 가진 열거 가능한 자체 속성만 `entries`에 담습니다. 목록에 없다고 해서 속성이 없는 것은 아닙니다. 다음 옵션으로 범위를 넓히며, 셋 다 기본은 `false`입니다. MCP `inspect_object_handle`도 같은 이름의 인자를 받습니다.
  - `includeNonEnumerable`: 열거할 수 없는 자체 속성을 더합니다(`enumerable: false`).
  - `includeSymbols`: Symbol 키의 자체 속성을 더합니다(`isSymbol: true`). 열거할 수 없는 Symbol 속성도 담습니다.
  - `includePrototype`: `entries`는 그대로 두고, 프로토타입의 `tag`와 `objectId`를 결과의 `prototype`에 담습니다. 클래스의 메서드와 getter처럼 프로토타입에 있는 속성은 이 `objectId`를 `includeNonEnumerable: true`로 다시 조회해 봅니다.
- 배열·TypedArray·`Map`·`Set`은 원소만 담으므로 `includeNonEnumerable`과 `includeSymbols`를 줘도 `entries`가 늘지 않습니다.
- `limit`은 기본 50, 최대 200입니다. `inspectObject`는 1보다 작은 `limit`을 1로, 200보다 큰 값을 200으로, 음수 `offset`을 0으로 바꾸며 실제로 쓴 값을 결과의 `offset`과 `limit`에 담습니다. MCP 도구는 이 범위를 벗어난 인자를 오류로 거부합니다. `totalCount`는 고른 옵션에서의 전체 항목 수이고, `hasMore`가 `true`이면 `offset`을 `limit`만큼 늘려 이어서 조회합니다.
- 핸들은 `WeakRef` + `FinalizationRegistry` 기반이라 GC를 막지 않습니다(회수된 객체는 `{ found: false, reason: "expired" }`). getter는 자동 실행되지 않으며 `evaluateGetterKey`(MCP에서는 별도 도구 `evaluate_object_getter`)로 명시 요청할 때만 실행됩니다(부수효과 주의). `captureValues: false`·오프라인 세션·운영 빌드(`dist/prod/`)에서는 비활성화됩니다.

## bridge

`connectInspectionBridge`는 collector를 하나 두고, 두 호스트에 WebSocket으로 하나씩 연결합니다.

| 옵션 | 뜻 | 기본값 |
| --- | --- | --- |
| `mcpHostUrl` | `behavon-devtools-mcp`의 bridge 주소 | `ws://127.0.0.1:9228` |
| `uiHostUrl` | `behavon-devtools-ui`의 bridge 주소 | `ws://127.0.0.1:9229` |
| `collector` | 쓸 collector. 주면 `close()`가 이 collector를 끊지 않습니다. | 새로 만듦 |
| `collectorOptions` | `collector`를 주지 않았을 때 새로 만들 collector의 옵션 | 없음 |
| `recordingMode` | 브리지가 만든 collector의 기록 시작 방식(`"manual"`은 호스트의 Start Recording까지 대기, `"on-connect"`는 첫 호스트 연결부터 마지막 종료까지 자동 기록) | `"manual"` |
| `allowPeerControl` | 페어링된 원격 PQC 피어에 이 세션의 기록 제어·세션 종료·명시적 getter 실행을 허용할지 | `false` |
| `runtimeId` | 호스트에 알릴 런타임 id | `runtimeInspector.runtimeId` |
| `sessionLabel` | 호스트 화면에 보일 이름 | 없음 |
| `viewDefaults` | Watch 경로 목록과 Timeline의 Watch Signal 하나 | 없음 |
| `reconnect` | 연결이 끊기거나 실패하면 다시 연결할지 | `false` |
| `reconnectIntervalMs` | 다시 연결하기 전 기다리는 시간 | `2000` |
| `allowDispatch` | Opt-in: DevTools UI / MCP에서 활성 라이브 Model의 공개 Signal을 수동 발화(`dispatchSignal`)하도록 허용 | `false` |
| `createSocket` | 소켓을 만드는 함수 | 전역 `WebSocket` |

반환 객체는 `mcpHostUrl`, `uiHostUrl`, `runtimeId`, `sessionLabel`, `collector`, `connected`, `close()`를 제공합니다. 호스트와 연결해도 브리지가 만든 Collector는 기본적으로 기록하지 않습니다. 현재 Model은 바로 조회할 수 있습니다. 이전처럼 첫 호스트 연결부터 마지막 연결 종료까지 기록하려면 `recordingMode: "on-connect"`, 호스트 연결 전부터 기록하려면 `collectorOptions: { autoConnect: true }`를 지정하세요. 앱이 넘긴 Collector의 구독은 앱에서 관리합니다.

MCP가 제공한 `uiPath`를 웹이나 데스크톱의 명령 팔레트에서 Open shared location으로 여세요. 반대 방향은 Copy Agent Context의 `bridge:<id>`를 MCP의 `sessionId`로 사용하세요. 타임라인의 특정 이벤트는 `get_timeline_events`의 `fromSequence`와 `toSequence`를 같은 번호로 지정합니다. 브리지 ID는 인증 토큰이 아니며 구형 링크와 오프라인 파일은 같은 실행본을 보장하지 않습니다.

페어링된 원격 피어는 기본적으로 조회만 할 수 있습니다. 대상 앱이 `allowPeerControl: true`를 지정하면 해당 세션에서 기록 제어, 세션 종료, 명시적 getter 실행을 허용합니다. Signal 실행에는 `allowDispatch: true`도 필요합니다. 직접 연결한 UI와 MCP의 공통 권한은 그대로입니다. 이 제한은 호스트가 검사하므로 UI·MCP 호스트도 함께 업데이트하세요.

웹과 데스크톱에서 Start Recording을 누르면 같은 세션의 모든 도구에 적용됩니다. Include Event Values는 기본으로 켜져 있습니다. 해제하면 새 이벤트의 값만 생략하며 앱의 마스킹은 유지합니다. 이미 기록된 이벤트, Model 상세 조회, 내보내기의 `modelInspections`는 바뀌지 않으며 이 값들은 앱의 `captureValues`로만 가립니다. 내보내기의 `recording.includeValues`도 이벤트 값의 포함 여부만 나타냅니다. Pause는 구독을 유지하고 Stop Recording은 구독과 실행 중인 장기 통계를 중지합니다. 마지막 호스트가 끊겨도 수동 기록은 종료됩니다. Live Poll과 이상 징후 자동 감시는 기본으로 꺼져 있습니다. Live Poll을 켜면 주기마다 Model 목록을 다시 읽습니다(Relationship Graph와 Problems / Performance 탭에서는 주기 갱신이 멈춥니다). 탭 전환은 Model 목록을 다시 읽지 않으므로 Live Poll이 꺼져 있으면 Refresh로 갱신합니다. 기록 전후의 공백은 이벤트 0건을 뜻하지 않습니다. 내보내기의 `recording`은 마지막 기록 상태를, `recordingIntervals`는 버퍼에 이벤트가 남은 각 구간의 번호·첫 순번·끝 순번·시작·종료 시각을 담습니다. 종료 시각이 null이면 내보낸 시점에 아직 기록 중이었습니다. 이 필드가 없는 예전 파일의 기록 범위는 알 수 없습니다.

### 토큰과 양자내성암호(PQC) 전송(`behavon-devtools-bridge/v2`)

두 호스트는 주소에 자기 토큰(`?token=...`, **최소 8자 이상**)이 있는 연결만 받습니다. 토큰은 호스트를 띄울 때마다 32자 임의 값으로 새로 만들어지고, 호스트가 토큰이 붙은 주소를 출력합니다. 기본 주소에는 토큰이 없으므로 그대로는 거부됩니다. 주소는 `ws://127.0.0.1:9229/?token=...`처럼 스킴이 붙은 절대 주소로 넘깁니다. `/bridge?token=...` 같은 상대 주소는 해석할 기준 주소가 없어, `connectInspectionBridge`가 경고를 한 번 남기고 그 호스트에는 연결하지 않습니다.

- **전송 암호화**: `connectInspectionBridge`는 WebSocket Upgrade URL에서 `?token=`을 제거하며 원문 토큰이나 무솔트 해시를 URL에 싣지 않습니다(서버는 `?token=`이 남아 있는 Upgrade 요청을 즉시 거부합니다). `ws://`(기본)와 `wss://`(선택적, 예: TLS 리버스 프록시 경유)를 모두 지원합니다.
  - 연결 직후 **X25519 + ML-KEM-768(FIPS 203)** 하이브리드 키 교환과 **핸드셰이크별 랜덤 32바이트 salt `scrypt`** PSK 바인딩으로 상호 인증을 마친 뒤, 모든 `hello`·질의·응답 프레임을 방향별 키와 단조 증가 64-bit 카운터 논스를 쓰는 **ChaCha20-Poly1305**로 암호화합니다.
  - 미인증 핸드셰이크는 동시 대기 상한과 IP별 접속 차단으로 보호됩니다.
  - 인증 전에는 64 KiB를 넘는 프레임을 받지 않고 1009로 닫으며, 인증이 끝난 연결의 프레임 한도는 32 MiB입니다. 인증 전에 받은 바이트가 모두 합쳐 129 KiB를 넘어도 프레임이 끝나기를 기다리지 않고 바로 끊습니다.
- **운영 빌드 및 오프라인 제외**: PQC 암호 코드는 `dist/inspector.js`·`dist/dev/inspector.js`·`dist/qa/inspector.js`에만 인라인 번들되며 운영 빌드(`dist/prod/`)에는 포함되지 않습니다. 오프라인 JSON 파일(`exportSession`)은 전송계층 PQC 대상이 아닙니다.

```ts
connectInspectionBridge({
  mcpHostUrl: "ws://127.0.0.1:9228/?token=my-dev-token",
  uiHostUrl: "ws://127.0.0.1:9229/?token=my-dev-token",
  sessionLabel: "my-app",
  viewDefaults: {
    watch: [{ model: "Cart", path: "output.total" }],
    watchSignal: { model: "Cart", signal: "checkout" },
  },
})
```

### Watch 기본값을 코드로 지정하기

`viewDefaults.watch`는 이름이 일치하는 각 Model의 Watch에 경로를 추가합니다. 최대 50개까지 지정할 수 있고 경로는 512자, Model 이름과 Signal 이름은 각각 200자까지입니다. Model 함수 자체를 넘기면 실행 시점의 함수 이름으로 비교하므로 이름을 줄이는 빌드에도 쓸 수 있습니다. 이름이 빈 함수는 `AnonymousModel`로 처리합니다. 운영 번들에 선언과 함수 참조가 남지 않도록 위의 `if (import.meta.env.DEV)` 동적 import 블록 안에서 연결하세요.

화면에서 추가한 경로와 선언한 경로가 겹치면 한 줄만 표시합니다. 선언한 줄을 지우면 같은 화면에서 해당 인스턴스를 새로고침하거나 다시 연결해도 숨겨집니다. 화면을 새로 열면 선언을 다시 적용합니다. Timeline의 `watchSignal`은 이름이 맞는 첫 활성 Model의 Signal 하나를 선택합니다. 직접 선택하거나 해제한 값이 우선합니다.

이 옵션은 탭을 바꾸거나 기록을 시작하거나 Signal을 호출하지 않습니다. UI는 `view-defaults-v1`을 지원하는 연결에서 `getViewDefaults`로 선언을 읽습니다. 선언이 없는 연결과 오프라인·인프로세스 수집기에서는 `{ viewDefaults: null }`을 반환합니다.

### 연결 수명

- 연결이 열리면 Behavon이 런타임 id, `sessionLabel`, collector 상태를 담은 `hello`를 보냅니다.
- 그 뒤로는 호스트가 묻고 Behavon이 답합니다. Behavon이 이벤트를 먼저 밀어 보내지는 않습니다. 호스트는 collector를 멈추고(`pause`), 다시 시작하고(`resume`), 지우고(`clear`), 버퍼·깊이 정책을 조정(`configure`)할 수 있습니다.
- 답이 프레임 한도(32 MiB)를 넘으면 Behavon은 그 조회만 오류로 답하고 연결은 그대로 둡니다. 오류 문구에 답 크기와 한도, 줄일 인자(`maxEntries`, `maxStringLength`, `maxDepth`)가 적힙니다.
- 두 연결은 따로 움직입니다. 한 호스트가 떠 있지 않아도 다른 쪽은 연결됩니다.
- 연결 실패, 전송 오류, 전역 `WebSocket`이 없는 경우도 Behavon에 오류를 던지지 않습니다. `reconnect: true`면 `reconnectIntervalMs` 뒤에 다시 연결합니다. 주소에 `?token=`이 없거나 8자보다 짧을 때, 호스트가 토큰을 거부했을 때, 호스트가 같은 토큰을 가졌음을 증명하지 못했을 때는 다시 연결하지 않습니다. 인증이 끝난 연결이 전송 오류로 끊긴 경우에는 다시 연결합니다.
- `close()`는 두 소켓을 닫고 다시 연결하지 않습니다. bridge가 만든 collector면 기록도 끝냅니다.

### 버전이 다를 때

Behavon과 호스트가 쓰는 bridge 프로토콜 버전이 다르면 서로의 메시지를 읽지 못합니다. 그때는 양쪽에 알립니다.

- Behavon은 호스트마다 한 번 `console.warn`으로 그 호스트의 주소와 두 버전을 알립니다. 그러고는 그 호스트와의 연결을 닫고 다시 시도하지 않습니다(`reconnect: true`여도 같습니다). 버전을 맞춘 뒤 앱을 다시 시작하거나 `connectInspectionBridge`를 다시 호출해야 그 호스트에 붙습니다. 다른 호스트와의 연결은 그대로입니다.
- 호스트는 그 세션에 두 버전을 기록하고, 이 접속을 지연 차단 대상 실패 1회로 셉니다([접속 차단과 접속 기록](#접속-차단과-접속-기록)). UI 화면은 경고 막대와 세션 목록의 "protocol mismatch" 표시로 보여 주고, UI와 MCP에서 그 세션을 조회하면 두 버전을 적은 오류가 납니다.
- 상대가 보낸 `protocol`이 `behavon-devtools-bridge/v<숫자>` 꼴이 아니면 Behavon이 아닌 것으로 보고, 세션을 남기지 않고 바로 닫으며(1008) 영구 차단 대상 실패 1회로 셉니다. JSON 객체가 아닌 첫 메시지도 같습니다. 받은 값은 저장하거나 되돌려 보내지 않습니다.

### 접속 차단과 접속 기록

`behavon-devtools-ui`와 `behavon-devtools-mcp`는 브리지 포트와 피어 포트에서 인증에 이르지 못한 접속을 IP별로 셉니다. Origin 헤더는 구분에 쓰지 않습니다.

- 영구 차단 대상: Behavon이 보내지 않는 것입니다. 우리 형식이 아닌 첫 메시지, 인증 전 프레임 한도(64 KiB)나 누적 한도(129 KiB)를 넘는 것이 여기에 듭니다. 기본값으로 1회면 그 IP를 차단 목록에 올립니다.
- 지연 차단 대상: 형식은 맞지만 실패한 접속입니다. 버전 불일치, 틀린 토큰, 인증 시간 초과가 여기에 듭니다. 한 번마다 그 IP를 잠시 막고(처음 60초, 다음 10분) 응답은 `429`입니다. 기본값으로 연달아 3회면 차단 목록에 올립니다. 그 IP에서 인증이 한 번 성공하면 횟수를 다시 셉니다.
- 차단 목록은 사용자 설정 폴더(`BEHAVON_DEVTOOLS_CONFIG_DIR`, 없으면 `%APPDATA%`·`~/Library/Application Support`·`$XDG_CONFIG_HOME` 또는 `~/.config`) 아래 `behavon-devtools/blocked-ips.txt`에 IP 한 줄씩 들어갑니다.
  - 목록에 있는 IP의 업그레이드는 `403`으로 거부되고 기록하지 않습니다. 그 줄을 지우면 풀립니다.
  - 같은 PC의 앱은 모두 `127.0.0.1`이므로 로컬 포트에서 걸린 차단은 그 PC의 모든 앱을 막습니다.
- 두 횟수는 CLI의 `--block-after-delayed <n>`·`--block-after-permanent <n>`과 Devtools 앱 설정 창에서 바꿉니다.
- 거부한 접속은 같은 폴더의 `connection-log.jsonl`에 한 줄씩 남습니다. 한 줄에는 시각, 포트, IP, Origin, 거부 사유, 상대가 보낸 값의 앞 128자와 원래 길이, 횟수가 들어갑니다. 60초 안에 똑같이 반복된 거부는 한 줄로 묶어 횟수를 적고, 파일이 1 MiB를 넘으면 `connection-log.1.jsonl`로 옮기고 새로 씁니다.
- 피어 포트는 인증된 원격 연결이 하나 있는 동안 새 연결을 `503`으로 거부하고, 그 연결이 끊기면 다시 받습니다. 응답 없이 끊긴 연결은 keepalive가 끊겼다고 판단하는 때에 자리를 비웁니다.
- 피어 포트에 접속하는 쪽은 `403`·`429`·`503`으로 거부되면 계속 다시 접속하고, 거부 사유를 피어 상태의 `lastError`에 영어 문장으로 남깁니다. 인증 전에 1008로 닫히면 다시 접속하지 않지만, 사유가 인증 시간 초과이면 다시 접속합니다.

`behavon`과 DevTools 패키지를 같은 프로토콜을 쓰는 버전으로 설치한 뒤 앱을 다시 시작해 접속합니다. 경고와 오류 글에도 같은 안내가 들어 있습니다.

## 호스트 실행

DevTools 호스트 패키지(`behavon-devtools-ui`, `behavon-devtools-mcp`)를 실행하려면 **Node.js 24 이상**이 필요합니다.

UI 호스트는 화면과 bridge를 같은 포트(기본 9229)에서 엽니다.

```sh
npx behavon-devtools-ui --token my-dev-token
```

기본 모드에서 `behavon-devtools-mcp`는 포트 `9228`을 WebSocket 브리지(`/`)와 공유하는 로컬 Streamable HTTP MCP 서버(`http://127.0.0.1:9228/mcp`)로 실행됩니다. 토큰은 `--token`이나 환경 변수 `BEHAVON_DEVTOOLS_TOKEN`으로 지정한 뒤 MCP 클라이언트에 HTTP 엔드포인트를 등록하세요(Claude Desktop 같은 stdio 전용 클라이언트는 `--stdio` 사용):

```json
{
  "mcpServers": {
    "behavon-devtools": {
      "type": "http",
      "url": "http://127.0.0.1:9228/mcp",
      "headers": {
        "Authorization": "Bearer my-dev-token"
      }
    }
  }
}
```

### 원격 PQC v2 피어 연동 (4단계 아키텍처)

평문 HTTP 노출이나 TLS 인증서 없이 다른 머신의 Behavon 앱을 디버깅하려면 머신 A DevTools(앱 실행 측)와 머신 B DevTools(개발자 PC · AI 에이전트 측)를 `behavon-devtools-peer/v2`(`X25519 + ML-KEM-768 + salted scrypt PSK + ChaCha20-Poly1305`)로 직접 연결합니다:

> `[머신 A] Behavon 앱 ─(127.0.0.1 WS)─► DevTools A ══(PQC v2 /peer)══► DevTools B ─(127.0.0.1 /api, /mcp)─► UI / AI 에이전트 [머신 B]`

- 정방향(`B → A`, Host가 기본 `9231`/`9230` 리슨)과 역방향(`A → B`, 머신 A가 NAT/방화벽 뒤일 때 Consumer가 리슨)을 모두 지원합니다.
- 단독 `behavon-devtools-ui` / `behavon-devtools-mcp`(`--peer-role`, `--peer-listen`, `--peer-connect`, `--peer-token`, `--peer-label`)와 `behavon-devtools-app`(`Settings → Remote Peer (PQC v2)`)은 완전히 동일한 프로토콜로 상호 운용됩니다.
- 공유 토큰 대신 리스너가 페어링할 수 있습니다. 리스너가 256비트 비밀이 든 일회용 URI를 열고(`--peer-pair`, 앱에서는 **Start Pairing**), 상대 피어가 그것을 붙여 넣으면(`--peer-pair-uri`, 앱에서는 **Pair**), 리스너가 인증된 채널로 256비트 피어 키를 발급합니다. 양쪽에 비교할 여섯 자리 코드가 표시됩니다. 옵션, 키 저장 위치, 키 삭제 방법은 각 패키지 README에 있습니다.
- 로컬 UI·로컬 MCP·원격 UI 피어·원격 MCP 피어는 각각 독립된 토큰(최소 8자)을 사용하며, 외부 피어 포트는 비-WebSocket HTTP 요청을 `426 Upgrade Required`로 즉시 거부합니다.
- 원격 조회는 답이 건너오는 동안에는 끊지 않고, 5초(`requestTimeoutMs`)에 1초를 더한 시간 동안 아무것도 오지 않으면 실패합니다. 피어는 15초마다 서로 ping을 보내고, 두 주기 연속 아무것도 받지 못한 링크만 끊고 다시 접속합니다. 도착 중인 큰 답의 바이트도 받은 것으로 칩니다.

두 호스트 모두 `--port`로 포트를 바꿀 수 있습니다. 바꿨다면 `mcpHostUrl`이나 `uiHostUrl`도 같은 주소로 맞추세요. 그 밖의 옵션은 각 패키지의 README에 있습니다.

## 오프라인 형식

`exportSession()`은 JSON으로 저장할 수 있는 `ExportedInspectionSession`을 돌려줍니다.

| 필드 | 뜻 |
| --- | --- |
| `schemaVersion` | 내보낸 세션 스키마 버전 (`INSPECTION_SESSION_SCHEMA_VERSION`) |
| `recording` | 내보낸 시점의 마지막 기록 상태(`InspectionRecordingStatus`). `state`(`"off"`·`"recording"`·`"paused"`·`"stopped"`), `includeValues`, `interval`, `revision`, `changedAt`, `source`와, 있을 때만 `startedAt`·`stoppedAt`·`clearedAt`을 담습니다. 예전 파일에는 없습니다. |
| `recordingIntervals` | 버퍼에 이벤트가 남은 구독 기록 구간의 배열. 각 구간은 `[번호, 첫 순번, 끝 순번, 시작 시각, 종료 시각]`이고, 종료 시각이 `null`이면 내보낸 시점에 아직 기록 중이었습니다. 시각은 런타임 타임스탬프입니다. 예전 파일에는 없습니다. |
| `valuesTransformed` | Collector가 `mask`나 함수형 `captureValues`로 값을 바꿔 기록했으면 `true`, 아니면 `false`. 바꾼 값인지 알 수 없는 예전 파일에는 없습니다. |
| `build` | 기록한 Behavon의 빌드 종류 `mode`(`"default"`·`"dev"`·`"prod"`·`"qa"`)와 `version`, 그리고 collector 옵션으로 지정했을 때의 `appVersion`·`appCommit`(`InspectionBuildInfo`). 예전 파일에는 없습니다. |
| `runtimeId` | 기록한 런타임 |
| `exportedAt` | 내보낸 시각 |
| `models` | 기록된 Model. 종료된 것도 포함합니다. |
| `relations` | Model 사이의 관계 |
| `events` | 보관 중인 이벤트 |
| `drops` | 버린 이벤트의 범위 |
| `modelInspections` | 살아 있던 Model의 상세. `captureValues`가 적용된 값입니다. |
| `hookNames` | (선택) Model ID 문자열을 Hook 순서의 `readonly (string \| null)[]` 이름에 대응시킵니다. UI가 해석한 변수 이름이며 모르는 이름은 `null`입니다. 로컬 경로와 호출 스택은 담지 않으며 예전 파일에는 없습니다. |
| `longTermStats` | (선택) 내보낸 시점에 누적 중이거나 보관된 장기 실행 분포·누수 추세 보고서(`LongTermStatsReport`). `getLongTermStats()`의 기본 `limit`과 달리 범주마다 모든 시리즈(최대 512개 키와 `(overflow)` 버킷 — 범주마다 1개, `io`는 종류별로 최대 3개)를 담습니다. |

`createOfflineInspectionCollector(session)`은 내보낸 기록을 다시 읽어 collector와 같은 방법으로 조회하게 해 줍니다. 살아 있는 런타임에 연결하지 않으므로 `connect()`는 아무 일도 하지 않고, `exportSession()`은 받은 기록을 그대로 돌려줍니다. 형식이 맞지 않으면 `TypeError`입니다: `session.events`가 배열이 아닐 때, `schemaVersion`이 있는데 1부터 현재 버전까지의 정수가 아닐 때, `valuesTransformed`가 있는데 불리언이 아닐 때, `models`·`relations`·`drops`가 있는데 배열이 아닐 때, `events`·`models`의 원소가 객체가 아니거나 필드의 타입이 틀릴 때입니다. `schemaVersion`이 없는 기록은 예전 파일로 읽습니다.

UI 호스트는 화면의 **Import JSON** 버튼이나 `--offline <file>`로, MCP 호스트는 `--session <file>`로 같은 파일을 읽습니다.

## 예제

```ts
import { createInspectionCollector, createOfflineInspectionCollector } from "behavon/inspector"

const collector = createInspectionCollector({
  captureValues: {
    mask: (key, value) => (key === "password" ? "[hidden]" : value),
  },
})

const Login = (initial: { user: string; password: string }) => {
  const [form] = Behavon.useState(initial)
  return form.user
}

const login = Behavon.createModel(Login, { user: "kim", password: "hunter2" })

const session = JSON.parse(JSON.stringify(collector.exportSession()))
// 내보낸 기록에는 "hunter2"가 없고 "[hidden]"이 있습니다
collector.disconnect()

const replay = createOfflineInspectionCollector(session)
// replay.getModels()에 Login Model이 있습니다
```

## 예제 2. 환불 완료 확인

실행마다 `runId`를 바꾸고 같은 단계의 재시도마다 `attempt`를 올립니다. 앱에서 환불 결과를 기다리는 함수를 넘기세요. 이 함수는 체크포인트가 전달한 신호로 대기를 중단해야 합니다.

```ts
import { runQaCheckpoint } from "behavon/inspector"

function checkRefund(
  attempt: number,
  waitForRefund: (signal: AbortSignal) => Promise<boolean | undefined>,
  signal?: AbortSignal,
) {
  return runQaCheckpoint({
    scenarioId: "checkout", inputVersion: "v1", runId: "run-42",
    stepId: "refund", attempt, timeoutMs: 3000, signal,
  }, waitForRefund)
}
```

예를 들어 `await checkRefund(1, waitForRefund)`는 관찰 함수가 반환한 `true`, `false`, `undefined`를 각각 `passed`, `failed`, `unavailable`로 바꿉니다. 예외는 호출자에게 전달됩니다. Inspector가 꺼져 있으면 관찰 없이 `unavailable`을 반환합니다.

Inspector가 켜져 있을 때 `timeoutMs`는 1~2,147,483,647의 정수여야 하며 범위를 벗어나면 `RangeError`가 발생합니다. 이미 취소된 신호를 넘기면 관찰 함수를 호출하지 않고 `cancelled`를 반환합니다. 대기 중 취소하면 `cancelled`, 제한 시간이 지나면 `timeout`을 반환하고 두 경우 모두 관찰 함수에 중단을 알립니다.

네 식별자는 공백만으로 채울 수 없고 `attempt`는 양의 안전한 정수여야 합니다. 잘못된 마커는 `TypeError`를 일으킵니다. 결과를 타임라인에서 확인하려면 먼저 기록을 시작하고 `behavon.qa` 이벤트를 찾으세요. 체크포인트 자체는 기록을 시작하지 않습니다.

## 진단, Diff, 경로 조회, 런타임 설정 및 opt-in Signal 발화

### 값 비교와 평가 이력

- `diffInspectionValues(before, after, options?)`: 직렬화된 스냅샷의 `added` / `removed` / `changed` 항목을 계산합니다.
  - `__behavonInspect__` 센티넬과 `__behavonTruncatedKeys__`는 원자 값으로 취급합니다. Map·Set은 직렬화된 내용으로 비교하여 해당 경로의 차이 하나로 보고합니다. 잘린 센티넬의 비교는 `partial: true`입니다.
  - `maxEntries`는 기본 200입니다. `maxEntries`와 `maxDepth`의 `NaN`은 생략한 것과 같습니다.
  - `basePath`(기본 빈 문자열)는 결과의 `path` 앞에 붙는 접두사입니다. `{ a: 1, b: [1, 2] }`와 `{ a: 1, b: [1, 3] }`을 비교하면 변경 경로가 기본에서는 `b[1]`, `basePath: "output"`이면 `output.b[1]`입니다. 비교할 부분을 고르는 필터가 아니므로 `basePath: "b"`를 줘도 전체 값을 비교하고 경로만 `b.b[1]`이 됩니다.
- `collector.getEvaluationHistory(options?)`: `fromSequence`/`toSequence`로 범위를 고릅니다. `EvaluationRecord.previousOutput`은 `model-committed` 이벤트에서 보존됩니다. 조회의 `limit`이 `NaN`이면 기본값을 씁니다.
- 브리지 RPC `getEvaluationHistory`와 MCP `get_evaluation_reasons`의 `includeDiff: true`는 부가 Diff를 요청합니다. 생략하면 부가 Diff를 계산하지 않습니다. 코어 조회 옵션과 구분합니다.

### 경로 조회

- `lookupInspectionPath(root, path)`: 점·인덱스·따옴표 키 경로(예: `output["a.b"][0]`, `hooks[0].value.count`)로 하위 값을 추출합니다. 프로토타입 키(`__proto__`, `constructor`, `prototype`)를 차단하고 `captureValues: false`일 때 `omitted: true`를 반환합니다.
- `inspectModel({ modelId, path })`: 같은 경로 문법으로 Model의 하위 값을 조회합니다.

### 진단과 런타임 설정
- `collector.getDiagnosticsSummary(options?)`: 전체 버퍼를 기준으로 느린 Model, 낭비 확정(`outputChanged === false`), 재시도, 평가 오류, 활성/수동 중복 Signal→Slot 연결, 중첩을 포함한 Signal 호출 빈도를 집계합니다(`truncated`·`droppedEventCount` 포함).
- `collector.getConfig()`: 현재 런타임 설정을 조회합니다.
- `collector.setConfig({ maxEvents?, maxDepth?, trackDisposedAccess? })`: 링 버퍼 크기와 직렬화 깊이를 변경합니다. `maxEvents`를 줄이면 즉시 오래된 이벤트를 버립니다. `captureValues: false`와 사용자 `mask`는 보호하며 오프라인 collector의 변경은 거부합니다.

### opt-in Signal 발화
- `connectInspectionBridge({ allowDispatch: true })`: 기본값이 `false`인 opt-in 옵션으로, 활성화 시 `hello.capabilities`에 `"dispatch-signal"`을 싣고 **활성 라이브 Model의 공개(`exported`) Signal 전용** `dispatchSignal` / MCP `dispatch_signal` 호출을 허용합니다.
- `dispatchSignal`: 호출은 `withInspectionReason("devtools-dispatch", ...)`로 감싸지며 예외 발생 시에도 외부 `operationId`와 직렬화 오류를 함께 반환합니다. 관련 코드는 `dist/prod/`에서 완전히 제거됩니다.

## 조건을 처음 만족한 확정 찾기

Devtools의 Watch에 입력 또는 출력 경로를 추가하고 **History**에서 연산자와 JSON 값을 지정합니다. 확정 번호를 누르면 원인을 추적할 수 있습니다. 문자열은 최대 200자까지 표시하며, 온전히 기록된 문자열은 전체 값으로 비교합니다.

기록에서 잔액이 처음 음수였던 시점을 찾으려면 라이브 또는 오프라인 수집기에 해당 세션의 Model ID를 지정합니다.

```ts
const history = executeInspectionQuery(collector, "getValueHistory", {
  modelId: 1,
  path: "output.balance",
  where: { op: "<", value: 0 },
  order: "newest",
  limit: 20,
})
```

경로는 `input` 또는 `output`으로 시작하며 최대 512자입니다. Hook 상태는 확정마다 기록되지 않습니다. 선택 조건 `where`에는 `<`, `<=`, `>`, `>=`, `==`, `!=` 중 하나와 숫자, 문자열, 불리언 또는 `null`을 지정합니다. 비교할 때 형을 변환하지 않습니다.

`rows`에는 조건이 거짓인 변화도 나옵니다. `firstMatch`는 값이 그대로인 확정까지 포함해 `fromSequence`부터 `toSequence`까지 양 끝을 포함한 기록에서 찾습니다. 기본은 오래된 순으로 200행이며 최대 2,000행입니다. 순서나 한도를 바꿔도 최초 일치 시점은 같습니다. 해당 `operationId`로 원인을 추적할 수 있습니다. 배열이나 객체처럼 값을 담은 경로에서는 기록만으로 앞 확정과 같은지 확인할 수 없으면 실제로는 바뀌지 않았어도 행이 나올 수 있습니다. 직렬화 한도에 잘린 값, getter, 읽지 못한 값(`Unreadable`), 앞 확정과 같은 함수인지 알 수 없는 함수가 들어 있는 경우입니다. 잘린 값이 들어 있는 행의 `status`는 `cut`입니다.

일치한 적이 없다고 결론짓기 전에 `completeness`와 `undecidedCommitCount`를 확인하세요. 키가 없는 경우(`missing`)와 직렬화 한도에 걸린 경우(`cut`)를 구분합니다. 기록 공백, 값 미수집, 비교할 수 없는 값 때문에 더 이른 일치를 놓칠 수 있습니다. MCP 도구는 `get_value_history`, 브리지 능력은 `value-history-v1`입니다.

직렬화는 `undefined`를 `{ __behavonInspect__: "Undefined" }`, 배열 빈칸을 `{ __behavonInspect__: "Hole" }`로 기록해 JSON 내보내기에서도 구분을 유지합니다. 값 이력에서 undefined는 `unsupported`이며 미변경 중복 행을 생략하고 `null` 조건에 일치하지 않습니다. 빈칸은 `missing`입니다. 구형 JSON 내보내기에서 이미 사라진 undefined 속성이나 `null`로 바뀐 배열 원소는 복원할 수 없습니다. 새 이벤트가 보관되지 않아도 drop 범위 병합 후 분석과 값 이력의 완전성 수치는 갱신됩니다.

`completeness.complete`는 보관된 기록이 그 Model의 생성부터 조회 시점까지를 빠짐없이 덮을 때만 `true`입니다. 오프라인 세션에서는 내보낸 시점까지입니다. `fromSequence`나 `toSequence`를 줘도 범위를 좁히지 않고 전체 기록을 기준으로 판정하며, `where`를 준 조회에서 그 구간에 보관된 확정을 모두 판별했는지는 `undecidedCommitCount`로 확인합니다. 다음 경우에는 `false`입니다.

- `connect()` 전에 만든 Model이거나 `clear()`로 생성 기록이 지워진 Model
- `disconnect()`나 `pause()`로 기록이 멈춘 상태의 조회, 그 상태에서 내보낸 세션
- 기록을 끊었다가 다시 시작해 보관된 기록이 한 구간으로 이어지지 않는 경우
- 버퍼에서 밀려나거나 필터 또는 `pause()`로 빠진 이벤트가 있는 경우
- 값을 수집하지 않은 경우, Collector가 `mask`나 함수형 `captureValues`로 값을 바꾸는 경우, 잘리거나 비교할 수 없는 값이 있는 경우
- 값을 바꿨는지 알 수 없는, `valuesTransformed` 필드가 없는 예전 파일을 연 오프라인 세션

값을 바꾼 Collector가 내보낸 세션도 라이브와 같이 조건을 평가하지 않고 그 확정을 `undecidedCommitCount`에 셉니다.

DevTools UI의 Watch History는 일치한 확정이 없을 때 `complete`가 `true`이고 `undecidedCommitCount`가 0이면 `No match`, 아니면 `Match unknown`으로 표시합니다.

Watch History는 오래된 순서로 페이지당 최대 200개 변경을 표시합니다. **Next page**는 마지막 표시 sequence의 다음 번호부터 조회하고, **First page**와 **Apply**는 현재 조건으로 처음부터 조회합니다. 전체 이력을 미리 읽거나 누적하지 않고 현재 페이지를 교체합니다. 표시된 sequence 범위와 잘림 여부는 현재 페이지 기준이며, 기록 공백과 값 미수집 알림은 별도로 유지됩니다. 세션·Model·감시 경로가 바뀌면 이력이 초기화되고 늦은 응답이 현재 결과를 덮어쓰지 않습니다. 세션이나 runtime 전환 시 Inspector의 Diff, Signal 초안·결과와 열린 라이브 드로어도 초기화되며, 같은 세션의 일반 폴링에서는 Diff를 유지합니다.

## 이상 현상과 미완료 작업(실험)

이 두 조회는 실험 기능이라 결과 타입이 안정되기 전에 바뀔 수 있습니다. 둘 다 부를 때 collector 버퍼에서 계산하므로 이벤트를 기록하는 동안에는 일을 더하지 않습니다. 버퍼가 바뀌거나 100ms가 지나기 전까지는 같은 결과를 다시 씁니다.

`collector.getAnomalies(options?)`는 `AnomaliesReport`를 돌려줍니다. `incidents`의 `AnomalyIncident` 하나는 한 규칙이 한 대상에서 낸 발생들을, 간격이 `cooldownMergeMs` 이하인 동안 묶은 것입니다.

| 규칙 | 보고하는 때(기본 임계치) | `thresholds` 키와 기본값 |
| --- | --- | --- |
| `evaluation-storm` | 한 Model이 1000ms 안에 25번 평가됨(60번이면 critical) | `evaluationStormCount` 25, `evaluationStormCriticalCount` 60 |
| `flush-storm` | 1000ms 안에 flush 45번(90번이면 critical) | `flushStormCount` 45 (critical은 이 값의 2배) |
| `signal-storm` | 한 Model의 한 Signal이 1000ms 안에 25번 호출됨 | `signalStormCount` 25 |
| `snapshot-churn` | 한 snapshot 경로가 1000ms 안에 25번 발행됨. 요약에 구독자 없는 발행 수를 적음 | `snapshotChurnCount` 25 |
| `propagation-cascade` | 한 루트 작업이 순방향 인과 깊이 12 또는 Model 20개에 닿음(최근 루트 작업 50개를 검사) | `propagationDepth` 12, `propagationModelCount` 20 |
| `wasted-evaluation-streak` | 출력이 바뀌지 않은 확정이 연속 8번(32번이면 warning) | `wastedStreakCount` 8 (warning은 이 값의 4배) |
| `unstable-reference-churn` | 내용은 같고 참조만 새로운 출력의 확정이 연속 3번. 값 감추기나 캡처 한도로 생략·절단된 값은 같음을 증명할 수 없어 세지 않음. 어느 깊이에든 빈 객체(private 필드와 Symbol 키는 `{}`로 직렬화됨), 접근자, `Unreadable`·`Symbol` 표식이 들어 있는 출력도 세지 않고, 함수는 이전 출력의 같은 자리와 같은 함수일 때만 같다고 봄. 이 규칙은 mask·캡처 함수를 쓰는 세션과 값 변형 여부 메타데이터가 없는 구형 세션도 제외함 | `unstableReferenceCount` 3 |
| `slow-evaluation` | 평가 한 번이 16ms(50ms면 critical) | `slowEvaluationMs` 16ms, `slowEvaluationCriticalMs` 50ms |
| `slow-flush-or-effect` | flush 한 번 또는 Effect setup/cleanup 한 번이 16ms | `slowFlushMs` 16ms |
| `instance-growth` | 버퍼 안에서 한 Model 이름의 생성이 종료보다 60개 많고, 종료 비율이 10% 미만이며, (라이브에서) 60개가 살아 있음 | `instanceGrowthNetCount` 60 |
| `connection-growth` | 같은 Model의 같은 Signal과 Slot을 잇는 활성 연결이 둘 이상, 또는 같은 이름 패턴의 연결이 60개 | `connectionGrowthCount` 60 (이름 패턴에만 적용. 중복 연결 기준 2개는 고정) |
| `stalled-future`, `stalled-resource`, `stalled-transaction`, `stalled-external` | 아래 미완료 작업의 경과 시간이 임계치 이상 | `stalledFutureMs` 5000ms, `stalledResourceMs` 5000ms, `stalledTransactionMs` 1000ms, `stalledExternalMs` 5000ms |
| `late-future-rejection` | 취소된 `useFuture` 실행이 나중에 실패함 | 없음 |
| `disposed-operation-access` | 종료된 Model의 setter나 dispatch가 불림(아래 disposed-access 추적을 켰을 때만) | 없음 |

이름이 `Ms`로 끝나는 키는 밀리초이고, `propagationDepth`는 인과 단계 수, 나머지는 횟수나 개수입니다. 표에 없는 키는 둘입니다. `stormWindowMs`(기본 1000ms)는 `evaluation-storm`, `flush-storm`, `signal-storm`, `snapshot-churn`이 횟수를 세는 시간 폭이고, `cooldownMergeMs`(기본 2000ms)는 발생들을 한 사건으로 묶는 간격입니다.

`thresholds`는 넘긴 그 조회에만 적용됩니다. 적지 않은 키는 기본값을 씁니다. `getAnomalies`는 음수·`NaN`·무한대를 준 키에도 기본값을 씁니다.

```ts
// 이 조회에서만 500ms 안에 20번 평가되면 보고합니다.
const strict = collector.getAnomalies({
  thresholds: { stormWindowMs: 500, evaluationStormCount: 20 },
})
// 다음 조회는 다시 기본값(1000ms 안에 25번)을 씁니다.
const usual = collector.getAnomalies()
```

20ms 간격으로 20번 평가된 Model이라면 `strict`에는 `evaluation-storm`이 있고 `usual`에는 없습니다.

기본 임계치는 비즈니스·도메인 Model 워크로드(연속 키보드 입력과 ~20Hz 키 반복, 다중 도메인 Model 대시보드, 25~50행 페이지네이션 테이블에서는 경고 오탐이 나지 않고 스로틀 없이 비즈니스 Model로 유입되는 30~60Hz 포인터·프레임 루프는 탐지하는 경계)를 기준으로 보정되어 있습니다. ECS처럼 도메인 시간 스텝 자체가 초당 60회 도는 시뮬레이션에서는 조회마다 `thresholds`로 조정합니다. `captureValues`가 켜져 있을 때는 `flush-completed`(`slow-flush-or-effect`) 시간에 커밋·스냅샷 값 직렬화 비용이 함께 포함됩니다. 그 밖의 옵션: `ruleIds`, `minSeverity`, `modelId`, `fromSequence` / `toSequence`, `referenceTimestamp`, `limit`(기본 100).

`collector.getPendingOperations(options?)`는 `PendingOperationsReport`를 돌려줍니다. 끝나지 않은 `useFuture` 실행, `useResource`의 열기·닫기, transaction, 외부 연산(`status: "started"`나 `"progress"`로 기록한 `recordExternalEvent`)과 `lateRejections`를 담습니다. 임계치(Future 5000ms, Resource 5000ms, transaction 1000ms, 외부 연산 5000ms) 이상 걸리고 있으면 `stalled`입니다. `onlyStalled: true`는 `stalled`인 작업만 돌려줍니다. 임계치는 종류별 키(`thresholds`의 `stalledFutureMs`, `stalledResourceMs`, `stalledTransactionMs`, `stalledExternalMs`)나 모든 종류에 함께 적용되는 `stalledThresholdMs`로 바꿉니다. 종료된 Model의 작업은 담지 않습니다. 단 `lateRejections`에는 종료된 Model의 실행이 나중에 거부된 것도 그 Hook 번호로 담깁니다.

`stalledThresholdMs`를 주면 `thresholds`의 종류별 값보다 우선합니다. 시작한 지 4000ms 된 `useFuture` 실행의 결과는 다음과 같습니다.

```ts
collector.getPendingOperations({
  thresholds: { stalledFutureMs: 10_000 },
}) // thresholdMs: 10000, stalled: false

collector.getPendingOperations({
  stalledThresholdMs: 3000,
  thresholds: { stalledFutureMs: 10_000 },
}) // thresholdMs: 3000, stalled: true
```

결과가 말해 주는 것과 말해 주지 못하는 것:

- 라이브 collector에서는 Hook 상태가 기준입니다. 라이브 Hook이 쉬고 있는 Future·Resource는 완료 이벤트가 걸러지거나 밀려났어도 담지 않습니다. transaction은 label state의 `locked`로 확인합니다. 외부 연산은 확인할 라이브 상태가 없습니다.
- `completeness`는 규칙에 필요한 이벤트를 모두 관찰했으면 `"exact"`, 일부가 빠졌을 수 있으면(밀려남, 걸러짐, 일시 정지 중 버림, 버퍼 밖의 시작 이벤트) `"lower-bound"`입니다. 일시 정지나 거르기로 빈 구간을 조용한 구간으로 읽지 않습니다.
- 시각은 이벤트 타임스탬프와 같은 시계(가능하면 `performance.now()`)이며 벽시계 시각이 아닙니다. 오프라인 세션은 `exportedAt`을 기준으로 재므로 나중에 열어도 작업이 더 오래된 것처럼 보이지 않습니다. `referenceTimestamp`로 기준 시각을 바꿉니다.
- `incidentId`는 `${ruleId}:${targetKey}:${firstSequence}`입니다. 이어지는 사건은 앞쪽 이벤트가 밀려나도, 그 전에 한 번 조회했다면 같은 id를 유지합니다.
- `dist/prod`는 오프라인 재생을 위해 collector를 남기므로 이 분석기도 운영 `behavon/inspector` 번들에 들어갑니다. 라이브 기록은 그곳에서 돌지 않습니다.

bridge 호스트는 `getAnomalies`, `getPendingOperations`로 부릅니다. bridge는 `hello.capabilities`에 `anomalies-v1`, `pending-ops-v1`(`inspectionQueryCapabilities`)을 알립니다. 그 capability가 없는 bridge에는 호스트가 부르지 않아야 합니다.

### 종료된 Model 호출(실험)

`useState`·`useLabelState`의 setter, `useReducer`의 `dispatch`, `useArrayState`의 setter는 Model이 종료 중이거나 종료된 뒤에는 아무것도 하지 않습니다. 정리하지 않은 타이머·리스너·Promise 콜백이 이를 계속 불러도 드러나지 않습니다. disposed-access 추적을 켜면 그 호출을 볼 수 있습니다.

- `createInspectionCollector({ trackDisposedAccess: true })`나 `collector.setConfig({ trackDisposedAccess: true })`.
- bridge `control`의 `configure` 동작에 `trackDisposedAccess`, MCP 도구 `control_recording`, devtools-ui Diagnostics 탭의 "Track Disposed Access" 스위치도 같습니다. 지금 값은 `getConfig()`와 세션 상태에 나옵니다. 기본값은 `false`입니다.
- 켜져 있는 동안 버려진 호출마다 `disposed-access` 이벤트가 `modelId`, `modelName`, `api`, `hookIndex`, `phase`(`"disposing"`이나 `"disposed"`), `accessCount`와 함께 기록됩니다. 한 핸들의 처음 세 호출에는 호출 스택 상단 프레임인 `callerStack`이 붙어 어디서 불렀는지 보여 줍니다(앞쪽 몇 프레임은 런타임 프레임입니다). 세 번째 이후에는 2의 거듭제곱 번째 호출만 기록해 타이머가 부르는 핸들이 버퍼를 채우지 않게 합니다.
- 이 설정은 런타임의 모든 collector가 함께 씁니다. 연결된 collector 하나라도 요청하면 켜져 있고, 마지막 요청자가 끄거나 연결을 끊으면 꺼집니다. collector가 없으면 기록하지 않습니다.
- 나머지 연산(`useMutable`, `useFuture`, `useResource`, `useMachine` 핸들, Input setter)은 종료 뒤 예외를 던져 스택에 호출 지점이 이미 드러나므로 추적하지 않습니다.
- 꺼져 있으면 버려진 호출마다 검사 한 번이 듭니다. 켜져 있으면 처음 호출들이 스택을 캡처합니다. 개발 빌드는 추적을 켜기 전에 종료된 Model도 이름이 나오도록 dispose 때 이 핸들에 Model 이름과 Hook 위치를 남깁니다. 운영 빌드에는 전혀 들어가지 않습니다.

## 실패 맥락과 성능 프로파일(실험)

`collector.getFailureContext(options?)`는 `FailureContextReport`를 돌려줍니다. `contexts`에는 최근 실패가 앞에 옵니다(기본 1개, `limit`로 20개까지). `operationId`로 한 작업의 실패를, `modelId`로 한 Model의 실패를 고릅니다. 실패는 평가 오류, 던진 Signal·Slot·Listener(`listener-thrown`), Effect 오류, 예외로 롤백된 transaction, 거절되거나 늦게 거절된 `useFuture` 실행, 실패한 `useResource` 열기·닫기, 오류로 종료된 Model, `status: "failed"` 외부 연산입니다. `FailureContext` 하나는 다음을 담습니다.

- `failure`: 종류, 이벤트, sequence, 작업, Model, Hook, 캡처된 오류와 `message`.
- `model`: `status`(`live`, `disposed`, `unknown`), 기록된 요약(`disposeReason`, `terminalError`), 지금(라이브) 또는 내보낸 시점(오프라인)의 Hook 상태. 종료된 Model에는 Hook 상태가 없습니다.
- `recentEvaluations`: 실패 시점까지 그 Model의 평가 최대 3개와 `inputDiff`(앞 평가 대비), `outputDiff`.
- `causalChain`: 역방향 인과 사슬. 루트가 먼저이고, 실패에 가까운 단계 최대 25개와 `unobservedBoundaries`.
- `surroundingActivity`: 실패 앞 15개, 뒤 5개 이벤트.
- `relatedAnomalies`: 그 Model이나 사슬 위 Model의 이상 현상 중 실패 5초 전부터 1초 뒤까지의 것 최대 5개.
- `completeness`: 앞선 평가나 원인이 밀려났을 수 있으면 `lower-bound`.
- `markdownBrief`: 같은 내용을 Markdown으로. 프롬프트나 이슈에 붙여 씁니다. 오류 메시지와 라벨은 개행을 공백으로 바꾸고 Markdown 기호를 이스케이프해 한 줄로 들어갑니다.

평가와 원인은 버퍼에서 가져옵니다. 밀려나면 되살릴 수 없고, 종료된 Model은 기록된 요약만 남습니다. 브리프에는 캡처된 값과 오류 메시지가 들어가므로, 공유하기 전에 민감한 값은 `captureValues`로 가립니다. 라이브에서는 버퍼가 바뀌거나 100ms가 지나기 전까지는 같은 결과를 다시 씁니다.

`collector.getPerformanceProfile(options?)`는 버퍼에서 모은 `PerformanceProfile`을 돌려줍니다(`fromSequence` / `toSequence`, 표마다 `limit`개, 기본 20).

| 부분 | 담는 것 |
| --- | --- |
| `flush` | flush 시간, `model-scheduled`부터 다음 flush까지의 시간, 평균 예약 Model 수, `evaluationShare`(flush 안의 평가 시간 ÷ flush 시간) |
| `models` | Model별 평가·확정·낭비 확정·재시도·오류 수와 평가 시간 |
| `signals`, `slots` | Slot과 Listener를 포함한 Signal 호출 전체 시간과 평균 팬아웃(`averageFanOut`, 호출당 Slot·Listener 전달 수), Slot 핸들러 시간 |
| `effects` | Effect별 setup·cleanup 시간과 오류 |
| `transactions` | 확정·롤백 수, 잠금 시간(확정의 `durationMs`, 시작부터 롤백까지), 참여 Model, 미뤄진 갱신 |
| `async` | `useFuture`·`useResource`별 시작·성공·실패·취소 수와 대기 시간. Model 종료로 취소·중단된 것도 이벤트로 남아 취소 수에 들어갑니다 |
| `memo` | Model의 확정 수 대비 `useMemo` 재계산 수(`useRules`는 세지 않음). `hitRate`는 `1 - recomputeCount / commitCount`(낮은 것부터). 라이브는 라이브 Hook을, 오프라인은 내보낸 Hook을 읽습니다 |
| `machines` | `useMachine`별 명령과 발행 이벤트 수 |

백분위는 nearest-rank 방식입니다. 표본이 없는 분포는 `count: 0`, `totalMs: 0`만 담습니다.

bridge 호스트는 `getFailureContext`, `getPerformanceProfile`로 부릅니다. bridge는 `failure-context-v1`, `perf-profile-v1`을 알립니다.

### 장기 누적 실행 분포와 누수 추세(실험)

단기 링 버퍼(`maxEvents`)는 오래된 이벤트를 밀어내므로 몇 시간·며칠 동안 가끔 튀는 지연이나 관리 대상의 느린 누수를 버퍼만으로는 볼 수 없습니다. 장기 누적 통계는 collector 안에서 이벤트를 스트리밍으로 고정 크기 버킷에 집계해 메모리를 일정하게 유지합니다.

- `collector.startLongTermStats(options?)`: 기록을 시작하고 `LongTermStatsStatus`를 돌려줍니다. 기본 `lightweightCapture: true`는 링 버퍼 이벤트에서 사용자 값의 깊은 직렬화를 생략합니다. `false`면 값 캡처를 유지합니다.
- `collector.stopLongTermStats()`: 누적을 중지하고 상태를 돌려줍니다.
- `collector.resetLongTermStats()`: 누적을 초기화하고 상태를 돌려줍니다.
- `collector.clear()`와의 분리: `clear()`는 단기 타임라인 버퍼만 비우고 장기 누적 통계는 건드리지 않습니다. `pause()`나 필터로 빠진 이벤트는 각각 `excludedPausedCount`, `excludedFilteredCount`에 따로 셉니다.
- 제외된 이벤트도 Model·Future·자원의 종료와 transaction의 수명을 반영하지만, 해당 이벤트의 실행 횟수·성공 횟수·시간 표본은 집계하지 않습니다. `openTransactions`는 독립 root transaction 수이며 합류 범위는 root와 같은 수명으로 셉니다. root의 commit·rollback은 다른 독립 transaction을 닫지 않습니다.
- `collector.getLongTermStats(options?)`: `LongTermStatsReport`를 돌려줍니다(`limit` 기본 50, 최대 515 — 범주가 가질 수 있는 전부인 512개 키와 `(overflow)` 버킷. 버킷은 범주마다 1개이고 `io`는 종류(`future`·`resource`·`external`)별로 1개씩 최대 3개).
  - `limit`은 돌려주는 보고서만 자르며, `exportSession()`과 devtools-ui의 디스크 보관은 `limit`과 무관하게 모든 시리즈를 담습니다.
  - **고정 메모리 분포(`LongTermDurationStats`)**: `longTermHistogramBoundsMs`(유한 경계 31개와 초과 구간을 포함한 32개 구간, `0ms`와 `<=0.1ms` 타이머 해상도 한계 구간 `subResolutionCount` 분리) 히스토그램과 정확한 `count`, `totalMs`, `sumSqMs`, `meanMs`, `stdDevMs`, `minMs`, `maxMs`, 히스토그램 추정 `p50Ms`·`p90Ms`·`p95Ms`, 그리고 인과 추적용 상위 5개 스파이크(`spikes`, `operationId`와 벽시계 `wallTimeMs` 포함)를 담습니다.
  - **집계 대상**: 스케줄러·트랜잭션 단계별 시간(`phases`: `"flush"` | `"schedule-latency"` | `"transaction-lock"` 3종).
  - 부모→자식 계층 경로 키(`ParentModel > ChildModel`)로 묶은 `models`·`signals`·`slots`·`effects`.
  - IO·비동기 대기(`io`: `useFuture`, `useResource`, 외부 연산).
  - 관리 대상 수 추세(`resourceTrend`: 최대 360점 다운샘플 시계열 `LongTermResourceTrendPoint[]` — `liveModels`, `activeConnections`, `snapshotSubscribers`, `pendingFutures`, `openResources`, `openTransactions`; `resourceTrendSummary`: 표본 수 `sampleCount`, `firstWallTimeMs`, `lastWallTimeMs`, `baseline`, `current`, `peak`, `netDelta`). 각 범주는 상위 512개 키를 넘기면 `(overflow)` 버킷으로 합쳐져 다일 실행에서도 키 수가 무한히 늘지 않습니다.
- `mergeLongTermStatsReports(older, newer, options?)`: 여러 실행의 `LongTermStatsReport`를 결합 법칙이 성립하는 방식으로 병합합니다(히스토그램 버킷 합산, 정확한 평균·표준편차 재계산, 상위 스파이크 재선별, 관리 대상 추세 재요약).
  - 합친 키가 범주당 512개를 넘으면 정렬 순서상 뒤쪽 시리즈와 입력에 있던 `(overflow)` 시리즈를 같은 병합 산술로 `(overflow)` 버킷에 합치고 `status.seriesOverflow`를 `true`로 둡니다.
  - 따라서 범주 합계는 병합 순서와 무관하게 보존됩니다. `limit`은 그 뒤 돌려주는 보고서만 자릅니다.
로컬 파일 저장·압축·보존 기간과 라벨 키 규칙은 [Devtools UI의 장기 통계 저장](../../../packages/devtools-ui/README.ko.md#장기-통계-저장)을 참고하세요. MCP는 이 파일을 읽기 전용으로 조회합니다.
- bridge 호스트는 `getLongTermStats` 쿼리와 `control`의 `startLongTermStats`·`stopLongTermStats`·`resetLongTermStats` 동작으로 제어하며, bridge는 `hello.capabilities`에 `long-term-stats-v1`을 알립니다.

## 외부 인과, 직렬화, 쿼리 및 PQC 전송 공개 export

### 외부 인과 연동(예: `behavon-query`)

- `withInspectionReason(reason, callback)`: 동기 실행 중 작업에 이유를 붙입니다. callback의 반환값과 예외를 그대로 전달하고 `finally`에서 이전 이유를 복원합니다. 운영 빌드에서도 callback은 실행되며 `await` 이후까지 이유를 유지하지 않습니다.
- `getCurrentCauseToken()`: 현재 실행 중인 Behavon 연산의 `CauseToken`을 반환하고, 연산 밖이면 `undefined`를 반환합니다.
- `getCauseTokenForSignal(signal)`: 등록된 시그널 객체(예: `AbortSignal`)에 연결된 `CauseToken`을 반환하고, 기록이 없으면 `undefined`를 반환합니다.
- `withCauseToken(token, fn)` / `withExternalCause(input, fn)`: 상위 `CauseToken` 또는 외부 연산에 연결된 인과 문맥 안에서 `fn`을 실행합니다.
- `recordExternalEvent(event)`: 활성 런타임 인스펙터에 구조화된 외부 타임라인·인과 이벤트(`source`, `eventKind`, `label`, `status`, `data` 등)를 기록합니다. 장기 통계 `io`는 `"progress"` 이벤트를 완료 건수나 대기 시간 표본으로 세지 않습니다. status가 없는 이벤트는 타임라인에만 남고 `io` 건수와 대기 시간에 세지 않습니다. 한 번에 끝난 연산은 `status: "completed"`와 `durationMs`로 기록합니다.
- `recordQaMarker(step, phase)`는 앱에서 단계 시작과 결과를 표시합니다. step에는 민감하지 않은 scenarioId, inputVersion, runId, stepId와 1부터 시작하는 attempt를 사용합니다. 기록을 켜지 않으며 토큰 반환이 이력 보존을 보장하지 않습니다.
- `runQaCheckpoint({ ...step, timeoutMs: 3000 }, signal => waitForRefund(signal))`는 앱이 제공한 완료 조건을 한 번 호출합니다. true, false, undefined는 각각 passed, failed, unavailable입니다. 취소와 시간 초과는 cancelled와 timeout입니다. 콜백에서 signal을 처리해야 대기 작업도 멈춥니다. 예외는 다시 던집니다. Inspector가 없는 운영 빌드에서는 콜백을 실행하지 않습니다.

### 직렬화·스키마·쿼리 헬퍼

- `INSPECTION_SESSION_SCHEMA_VERSION`: `ExportedInspectionSession.schemaVersion`에 기록되는 현재 스키마 버전 번호.
- `serializeInspectionValue(value, options?)`, `serializeInspectionValueWithIds(value, options?)`: 값을 인스펙션 형식으로 직렬화하거나 경로 → `objectId` 맵을 담은 `{ value, objectIds }`를 반환합니다.
- `diffInspectionValues(before, after, options?)`, `lookupInspectionPath(root, path)`: 직렬화된 인스펙션 값 사이의 구조적 Diff와 안전한 점·인덱스·따옴표 경로 조회 헬퍼.
- `inspectionBridgeProtocol`, `inspectionQueryCapabilities`: 현재 브리지 프로토콜 문자열(`"behavon-devtools-bridge/v2"`)과 확장 쿼리 capability 목록.
- `executeInspectionQuery(collector, method, params?, options?)`: 라이브·오프라인 collector에 브리지 RPC 쿼리를 직접 실행합니다.
- `longTermHistogramBoundsMs`, `mergeLongTermStatsReports(older, newer, options?)`: 장기 누적 히스토그램 경계 상수 배열과 다중 실행 `LongTermStatsReport` 병합 헬퍼.

### PQC `v2` 전송 헬퍼 및 상수(브리지 클라이언트·호스트용, `dist/prod/`에서 제거)

- `inspectionBridgePqcSuite`, `inspectionBridgeMinTokenLength`, `inspectionBridgeHandshakeTimeoutMs`: 전송 스위트 이름, 최소 토큰 길이(`8`), 핸드셰이크 타임아웃 상수.
- `inspectionBridgePreAuthMaxFrameBytes`, `inspectionBridgePreAuthMaxTotalBytes`, `inspectionBridgeMaxFrameBytes`, `isInspectionBridgeProtocolString(value)`: 인증 전 프레임 한도(64 KiB), 인증 전 누적 바이트 한도(129 KiB), 인증 뒤 프레임 한도(32 MiB), 값이 `behavon-devtools-bridge/v<숫자>` 꼴인지 판정.
- `validateBridgeToken(token)`, `prepareBridgeConnectUrl(url)`, `isSafeBridgeUpgradeUrl(requestUrl)`, `createBridgeHandshakeRateLimiter(options?)`: 토큰 검증, URL `?token=` 제거(`?tokenId=` 미전송. 상대 주소처럼 해석할 수 없는 주소와 8자보다 짧은 토큰에서는 `RangeError`를 던짐), Upgrade 시점 원문 토큰 차단, 미인증 핸드셰이크 동시 상한·IP별 rate-limit.
- `createBridgePqcServerHandshake(token)` / `createBridgePqcClientHandshake(token)`: 서버·클라이언트 측 하이브리드 `X25519 + ML-KEM-768 + scrypt + ChaCha20-Poly1305` 핸드셰이크 상태 머신.
- `DEVTOOLS_PEER_PROTOCOL_V2`, `getPeerRoleForMode(mode)`, `isPeerConnectMode(mode)`, `isPeerListenMode(mode)`: 원격 PQC `v2` 피어 프로토콜 상수와 피어 모드 판별 헬퍼.
- `parsePeerPairingUri(uri)`, `computePeerPairingSas(peerToken)`: 일회용 페어링 URI 파서와 양측 확인용 6자리 SAS 코드 계산기.
- `validatePeerConfig(config)`, `preparePeerConnectUrl(url, token)`, `createDevToolsPeerController(options)`: 원격 PQC `v2` 피어 설정 검증(`ws://` 및 선택적 `wss://`), 깨끗한 피어 접속 URL 생성, 정방향·역방향 피어 연결 제어기.
