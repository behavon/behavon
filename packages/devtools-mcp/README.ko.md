# behavon-devtools-mcp

[English](./README.md) | 한국어

실행 중인 **Behavon** 런타임과 내보낸 세션 파일을 디버깅하는 Model Context Protocol(MCP) 서버이자 WebSocket 브리지 호스트입니다.

## 설치

원격 `ping`·`control`은 목록의 기록 revision을 갱신하고 응답 `session`에도 최신 상태를 반환합니다. 최신 호스트는 ping으로 발견한 기록 revision 변경을 전체 세션 목록 재전송 없이 전파합니다. 구버전 호스트에서는 제어 재시도 전에 기록 상태 또는 ping을 조회하고, 구버전 소비자는 목록 revision 복구를 위해 업그레이드가 필요할 수 있습니다.

```bash
npm install -D behavon-devtools-mcp
```

`behavon`과 같은 버전을 쓰세요. Node.js 24 이상이 필요합니다.

## 기능

- **실시간 WebSocket 브리지 모드**: 브라우저나 Node.js에서 실행 중인 Behavon 앱(`"behavon/inspector"`의 `connectInspectionBridge`)에 연결합니다. 스트리밍 없이, 필요할 때 요청해서(Pull RPC) 가져옵니다.
- **오프라인 JSON 세션 모드**: `collector.exportSession()`이나 `export_session` 도구로 내보낸 세션을 불러와 관계 그래프와 양방향 인과 DAG를 오프라인에서 다시 만듭니다.
- **여러 세션 분리**: 여러 브라우저 탭, 백엔드 서비스, 오프라인 덤프를 `sessionId` / `runtimeId` / `sessionLabel`로 따로 추적합니다.

## Behavon 앱 연결 (개발 및 QA 환경)

```ts
import { connectInspectionBridge } from "behavon/inspector";

const bridge = connectInspectionBridge({
  mcpHostUrl: "ws://127.0.0.1:9228/?token=my-dev-token",
  sessionLabel: "web-app",
});
```

이 서버는 주소에 자기 토큰(`?token=`)이 있을 때만 연결을 받습니다. 기본 Streamable HTTP 모드에서는 시작 시 전체 `mcpHostUrl`과 Bearer 토큰을 stdout에 출력하며, `--stdio` 모드에서는 stderr에 출력합니다(이 경우 MCP 클라이언트가 재연결 시 서버를 다시 실행합니다). `--token`을 주지 않으면 실행할 때마다 토큰이 바뀌므로 `--token`(또는 `BEHAVON_DEVTOOLS_TOKEN`)으로 고정 토큰을 지정하고 MCP 클라이언트와 앱에 같은 토큰을 쓰세요.

`mcpHostUrl`을 생략하면 `connectInspectionBridge`는 토큰 없는 `ws://127.0.0.1:9228`로 연결하므로 거부됩니다. 같은 호출이 `behavon-devtools-ui`에도 `uiHostUrl`(기본값 `ws://127.0.0.1:9229`)로 연결합니다. 그 서버도 자기가 출력한 주소의 토큰이 있을 때만 연결을 받습니다.

`"production"` export 조건(`dist/prod/`)으로 해석되거나 `process.env.NODE_ENV`가 `"production"`이면(Node.js에서, 또는 번들러가 운영 빌드에서 이 값을 바꿔 넣은 경우) `connectInspectionBridge`는 소켓을 열지 않고, 직접 만든 collector도 기록하지 않습니다. `"production"` 조건이나 `process.env.NODE_ENV` 치환이 없고 `process` 전역도 없으면 bridge는 켜진 채로 있습니다. inspector 코드를 운영 번들에서 빼려면 개발 환경에서만 불러오세요. 예를 들어 `if (import.meta.env.DEV)` 안에서 동적 `import("behavon/inspector")`를 씁니다.

collector는 기본적으로 Hook 상태, Input, Output, action을 직렬화해 이 서버로 보냅니다. 민감한 값을 감추려면 `collectorOptions: { captureValues: (value) => ... }`를 넘기고 가린 값을 반환하세요.

## MCP 클라이언트에 등록

기본 모드에서 `behavon-devtools-mcp`는 포트 `9228`을 WebSocket 브리지(`/`)와 공유하는 로컬 Streamable HTTP MCP 서버(`http://127.0.0.1:9228/mcp`)로 동작합니다. 단독 `npx behavon-devtools-mcp`와 `behavon-devtools-app` 내장 MCP 사이드카가 동일한 설정 형식을 사용합니다.

고정 토큰으로 서버를 띄운 뒤:

```bash
npx behavon-devtools-mcp --token my-dev-token
```

Streamable HTTP 지원 MCP 클라이언트(Claude Code, Cursor, Windsurf 등)에 등록합니다:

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

stdio 전용 MCP 클라이언트(예: Claude Desktop)에서는 `--stdio`를 명시하세요:

```json
{
  "mcpServers": {
    "behavon-devtools": {
      "command": "npx",
      "args": ["behavon-devtools-mcp", "--stdio", "--token", "my-dev-token"]
    }
  }
}
```

## MCP 서버 실행

```bash
# 기본: http://127.0.0.1:9228/mcp Streamable HTTP MCP + ws://127.0.0.1:9228 브리지
npx behavon-devtools-mcp --token my-dev-token

# 포트 지정, 오프라인 세션 파일 미리 불러오기
npx behavon-devtools-mcp --port 9228 --session ./debug-session.json

# 오프라인 전용(HTTP /mcp만 제공, WebSocket을 열지 않음)
npx behavon-devtools-mcp --no-bridge --session ./debug-session.json

# stdio 전송 모드(stdio 전용 클라이언트용 명시적 opt-in)
npx behavon-devtools-mcp --stdio --token my-dev-token
```

| 옵션 | 뜻 |
| --- | --- |
| `--http` | 기본 Streamable HTTP(`/mcp`) 전송 모드의 명시적 별칭 |
| `--stdio` | stdio 전용 MCP 클라이언트를 위한 `StdioServerTransport` opt-in |
| `--host <host>` | 바인딩 호스트. 기본값 `127.0.0.1` 또는 `BEHAVON_DEVTOOLS_HOST`(비었으면 기본값). 빈 `--host`는 오류. 루프백이 아닌 주소는 암호화되지 않은 HTTP를 그 네트워크에 열므로 신뢰하는 네트워크에서만 쓴다 |
| `--port <port>` | HTTP `/mcp`와 WebSocket 브리지 공용 포트. 기본값 `9228` 또는 `BEHAVON_DEVTOOLS_PORT` |
| `--token <token>` | HTTP `Authorization: Bearer` / `X-Behavon-Token` 인증과 PQC `v2` PSK 브리지 인증(`X25519 + ML-KEM-768 + scrypt + ChaCha20-Poly1305`)에 쓰는 토큰(최소 8자 이상). 기본값 `BEHAVON_DEVTOOLS_TOKEN`, 없으면 실행할 때마다 임의 토큰 생성 |
| `--no-bridge` | WebSocket 브리지를 열지 않음 |
| `--session <file>` | 내보낸 세션 파일을 불러옴. 여러 번 쓸 수 있음 |
| `--session-dir <dir>` | 원격 HTTP 파일 도구는 기본 차단됩니다. 신뢰하는 운영자만 변경할 수 있는 기존 전용 폴더를 지정하면 그 안의 상대 경로만 사용합니다. 하위 폴더는 미리 만들고 내보낼 때 새 파일명을 사용하세요. 루프백·stdio는 미지정 시 기존 경로를 유지합니다. |
| `--json-ready` | HTTP 모드 전용: 리스닝 완료 시 stdout에 한 줄 JSON 출력(`--stdio`와 함께 사용 불가) |
| `--exit-on-stdin-eof` | HTTP 모드 전용: stdin EOF 시 정상 종료(`--stdio`와 함께 사용 불가) |
| `--peer-role <off\|host\|consumer>` | PQC v2 원격 피어(`behavon-devtools-peer/v2`) 역할. 기본값 `off` |
| `--peer-listen <host:port>` | `host`(정방향 `B→A`) 또는 `consumer`(역방향 `A→B`) 리스너 바인딩 주소. 기본 포트 `9230`(일반 HTTP는 `426` 거부) |
| `--peer-connect <ws://host:port/peer>` | `consumer`(정방향 `B→A`) 또는 `host`(역방향 `A→B`) 아웃바운드 접속 URL |
| `--peer-token <token>` | PQC v2 피어 PSK(최소 8자, `BEHAVON_DEVTOOLS_PEER_TOKEN` 폴백) |
| `--peer-pair` | `--peer-listen`과 함께: 상대 피어에 넣을 일회용 페어링 URI(5분 유효)를 출력합니다. 리스너는 토큰 없이 시작할 수 있고, 페어링이 토큰을 발급합니다 |
| `--peer-await-pairing` | `--peer-listen`과 함께: 저장된 토큰 없이 리스너를 띄우고 로컬 HTTP API(`POST /api/peer/pair/start`)를 통한 페어링 제안 생성을 대기합니다 |
| `--peer-advertise <ws://host:port/peer>` | 페어링 URI에 넣을 주소. 모든 주소(`0.0.0.0`, `::`)에서 리슨할 때 필수 |
| `--peer-pair-uri <uri>` | URI의 리스너와 페어링하고, 발급된 키를 저장한 뒤 접속합니다(`host`는 역방향 접속, `consumer`는 접속) |
| `--peer-forget` | 주어진 `--peer-listen` 또는 `--peer-connect` 주소의 저장된 키를 지우고 종료합니다 |
| `--peer-label <name>` | 원격 세션 출처 표시용 선택 별칭 |
| `--block-after-delayed <n>` | IP를 차단 목록에 올리기까지 연달아 허용하는 지연 차단 대상 실패(틀린 토큰, 다른 버전, 시간 초과) 횟수(기본 3); 1~1,000,000의 정수 |
| `--block-after-permanent <n>` | IP를 차단 목록에 올리는 영구 차단 대상 실패(Behavon 형식이 아닌 데이터) 횟수(기본 1); 1~1,000,000의 정수 |
| `--verbose` | `--session`으로 불러온 오프라인 세션 로그를 stderr에 씀 |

표에 없는 인자와 값이 빠진 옵션은 stderr에 그 인자를 적고 종료 코드 1로 끝납니다. `--`로 시작하는 값은 `--opt=value` 꼴로 넘깁니다(토큰은 `BEHAVON_DEVTOOLS_TOKEN`으로도 넘길 수 있습니다).

> **런타임 피어 동적 제어**: 로컬 엔드포인트 `GET /api/peer/status`와 `POST /api/peer/config`(로컬 MCP Bearer 토큰 인증)를 통해 서버 재시작 없이 피어를 동적으로 켜고 끌 수 있으며, 기존 MCP·Behavon 세션이 유지됩니다.

### 공유 토큰 대신 페어링

피어 토큰을 정해서 복사하는 대신 한 번 페어링할 수 있습니다. 리스너가 일회용 제안을 열고, 상대 피어가 그것을 붙여 넣습니다:

```bash
# 리스너(여기서는 머신 A, host)
npx behavon-devtools-mcp --peer-role host --peer-listen 0.0.0.0:9230 --peer-pair --peer-advertise ws://<machine-a>:9230/peer
# 출력: Pairing URI (valid once, until …): behavon-peer-pair:?url=…&secret=…&exp=…

# 상대 피어(머신 B, consumer)
npx behavon-devtools-mcp --peer-role consumer --peer-pair-uri 'behavon-peer-pair:?url=…'
```

- URI에는 페어링 핸드셰이크를 인증하는 256비트 비밀이 들어 있습니다(같은 PQC v2 핸드셰이크에서 이 비밀을 PSK로 씁니다). 신뢰하는 경로로 상대 피어에게만 전달하세요. 한 번만 쓸 수 있고, 5분 뒤 만료되며, 실패한 핸드셰이크는 접속 차단 규칙을 받고, 모든 IP를 합쳐 다섯 번 실패하면 폐기됩니다.
- 그 채널로 리스너가 새 256비트 피어 키를 발급합니다. 이어서 양쪽이 여섯 자리 코드(`123 456`)를 출력합니다. 두 코드를 비교하세요. 코드가 다르면 다른 누군가가 제안에 응답한 것이므로 키를 지우고 다시 페어링하세요.
- 키는 사용자 설정 폴더(Windows `%APPDATA%`, macOS `~/Library/Application Support`, 그 밖에는 `$XDG_CONFIG_HOME` 또는 `~/.config`; `BEHAVON_DEVTOOLS_CONFIG_DIR`로 변경 가능)의 `behavon-devtools/peer-keys.json`에 저장됩니다. 같은 `--peer-listen` 또는 `--peer-connect` 주소로 다시 시작하면 `--peer-token` 없이 이 키를 씁니다. 경로가 없는 `--peer-connect` 주소(`ws://host:port`, `ws://host:port/`)와 `token` 쿼리가 붙은 주소(`ws://host:port/peer?token=…`)는 `/peer` 주소와 같은 주소로 봅니다. `/peer/`처럼 접속 URL이 달라지는 주소는 다른 주소입니다. 저장된 키가 없으면 찾은 주소를 밝혀 `No stored peer key for connect ws://host:port/peer. Pass --peer-token or pair again.` 오류를 냅니다. Unix에서는 파일이 모드 `0600`으로 만들어지고, Windows에는 이런 모드가 없어 프로필 폴더의 기본 ACL에 의존합니다.
- `--peer-token`과 `BEHAVON_DEVTOOLS_PEER_TOKEN`이 저장된 키보다 우선합니다. `--peer-forget`은 저장된 키를 지웁니다.
- HTTP API(로컬 API 토큰): `POST /api/peer/pair/start`(`{ url?, ttlMs? }`), `POST /api/peer/pair/cancel`, `POST /api/peer/pair/accept`(`{ pairingUri, role: "host" | "consumer", label? }`), `GET /api/peer/token`. `GET /api/peer/status`의 `pairing`에 제안 상태가 나옵니다.

`behavon-devtools-ui`는 9229에서 받습니다. 앱은 `connectInspectionBridge` 한 번으로 둘 다에 연결합니다(이 서버는 `mcpHostUrl`, UI는 `uiHostUrl`).

## 코드에서 쓰기

CLI 대신 Node.js 코드에서 서버를 띄울 수 있습니다. 아래는 HTTP와 stdio MCP 서버가 세션 관리자 하나를 공유하는 예입니다. `port: 0`은 빈 포트를 고르고, stdout은 stdio MCP가 쓰므로 주소는 stderr에 출력합니다. `@modelcontextprotocol/sdk`는 직접 설치하세요.

```ts
import { once } from "node:events";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  createBehavonDevToolsMcpServer,
  createDevToolsMcpHttpServer,
  createDevToolsSessionManager,
} from "behavon-devtools-mcp";

const sessionManager = createDevToolsSessionManager();
const httpServer = createDevToolsMcpHttpServer({ sessionManager, port: 0, token: "my-dev-token" });
const mcp = createBehavonDevToolsMcpServer({ sessionManager, ownsSessionManager: false });

try {
  const { httpUrl, bridgeUrl } = await httpServer.start();
  console.error(httpUrl, bridgeUrl);
  await mcp.mcpServer.connect(new StdioServerTransport());
  await once(process, "SIGINT");
} finally {
  await mcp.close();
  await httpServer.stop();
  await sessionManager.closeAll();
}
```

서버 하나만 쓴다면 `sessionManager`를 넘기지 마세요. 서버가 관리자를 만들고, 자신의 `stop()`이나 `close()`에서 모두 닫습니다. 관리자를 직접 만들어 넘겼다면 마지막에 `sessionManager.closeAll()`을 호출하세요.

| 닫는 호출 | 브리지와 실시간 세션 | 오프라인·직접 등록한 세션 |
| --- | --- | --- |
| HTTP 서버 `stop()`, 서버가 만든 관리자 | 닫음 | 닫음 |
| HTTP 서버 `stop()`, 넘겨받은 관리자 | 닫음 | 남김 |
| MCP 서버 `close()`, 기본값(넘겨받은 관리자 포함) | 닫음 | 닫음 |
| MCP 서버 `close()`, `ownsSessionManager: false` | 남김 | 남김 |
| `sessionManager.closeAll()` | 닫음 | 닫음 |

브리지는 관리자마다 하나입니다. 관리자를 공유하는 HTTP 서버 중 하나만 멈춰도 브리지가 닫히므로, 다른 서버가 브리지를 쓰지 않을 때 `stop()`을 호출하세요.

## MCP 도구

| 도구 | 용도 |
| --- | --- |
| `list_sessions` | 연결된 실시간 런타임, 불러온 오프라인 세션, 브리지 URL 조회 |
| `select_session` | 여러 런타임을 디버깅할 때 기본 대상 세션 바꾸기(연결이 유지되는 동안 새 런타임이 붙어도 유지됨) |
| `load_offline_session` | 디스크의 내보낸 JSON 세션 파일 불러오기 |
| `close_session` | 실시간 세션 연결 끊기 또는 오프라인 세션 내리기 |
| `list_models` | 활성·종료된 Model 인스턴스 조회 |
| `inspect_model` | Model 하나의 Input, Output, Hook, Port, Observer 상세 조회(선택 `path` 하위 경로 추출 지원) |
| `inspect_machine` | `useMachine` 훅의 현재 term, 등록된 규칙, 순수 후보 매칭(`crl` 조건 미실행) 및 trace 이력 조회 |
| `inspect_object_handle` | `objectId`가 가리키는 살아 있는 객체를 읽기 전용으로 펼쳐 보기(`WeakRef`, 페이지네이션, getter 자동 실행 안 함) |
| `evaluate_object_getter` | 살아 있는 `objectId`의 getter 속성 하나를 명시 실행(부수효과 가능) |
| `get_relationship_graph` | 정적 Model 관계(`observation`, `port-reference`, 3자 `connection`, `listener`, `rule-input`, `snapshot-channel`, `external-store`) |
| `get_timeline_events` | 필터한 실행 타임라인 이벤트와 누락 구간(`evicted`, `paused`, `filtered`) |
| `get_evaluation_reasons` | Model이 재평가된 이유를 모은 로컬 원인(`commit`, `discard`, `retry`, `error`), `includeDiff` 구조 Diff 지원 |
| `get_diagnostics_summary` | 성능·이상 진단 요약: 느린 Model, 낭비 확정(`outputChanged === false`), 오류·재시도, 중복 활성 연결, 상위 Signal 빈도 |
| `get_anomalies` | 실험 기능. 자동 선별: 폭주, 전파 연쇄, 낭비·불안정 확정, 느린 작업, 인스턴스·연결 증가, 멈춘 비동기 작업, 늦은 거절, 종료된 Model 호출 |
| `get_pending_operations` | 실험 기능. 끝나지 않은 `useFuture` 실행, `useResource` 열기·닫기, 열린 transaction, 외부 연산과 정체 여부 |
| `get_failure_context` | 실험 기능. 실패 하나와 Model 상태, 최근 평가와 diff, 인과 사슬, 주변 이벤트, 관련 이상 현상, Markdown 브리프 |
| `get_performance_profile` | 실험 기능. 단계별 시간: flush와 예약 지연, 평가, Signal·Slot, Effect, transaction 잠금, 비동기 대기, `useMemo` 적중률 |
| `get_value_history` | `modelId`와 `path`(예를 들어 `output.balance` 또는 `input.stock`)로 보관된 확정에서 값이 바뀐 시점을 찾습니다. `where: { op: "<", value: 0 }`을 주면 행 제한에 걸려도 `firstMatch`에 잔액이 처음 음수였던 확정이 나옵니다. `completeness`와 `undecidedCommitCount`로 기록 누락과 판별 불가 건수를 확인하세요. 라이브 버퍼가 크면 조회 중 앱이 잠시 멈출 수 있습니다. `fromSequence`와 `toSequence`로 범위를 좁힐 수 있습니다. |
| `get_long_term_stats` | 실험 기능. 스트리밍 고정 메모리 장기 실행 분포(`p50/p90/p95/mean/stdDev/max`, 상위 인과 스파이크), IO 대기, 관리 대상 누수 추세 조회(`includePersisted` 활성화 시 `behavon-devtools/long-term-stats` 디스크 기록과 읽기 전용 병합, 세션과 다른 `label`은 그 라벨의 기록만 조회) |
| `get_signals_and_transactions` | 중첩 Signal→Slot 전달 트리와 Transaction 기록 |
| `trace_causality` | 역방향("왜 실행됐나?") 또는 정방향("무엇에 영향을 줬나?") 인과 DAG 재구성 |
| `get_recording_status` | 원격 피어는 기본 조회 전용. 앱의 `allowPeerControl: true`로 제어 허용. 세션의 최신 기록 상태와 `data.recording.revision` 조회. 목록은 이전 상태일 수 있음 |
| `control_recording` | 수동 기록 세션에서 최신 `expectedRevision`과 함께 `start`(기본 `includeValues: true`), `stop` 등을 실행. 모든 도구에 적용. 삭제 시 `sessionId`와 `confirmClear: true` 필수. 실시간 세션의 기록 일시정지·재개·비우기, 버퍼·깊이·disposed-access 추적(실험) 설정(`configure`), 장기 누적 통계 제어(`startLongTermStats`, `stopLongTermStats`, `resetLongTermStats`, `lightweightCapture`) |
| `dispatch_signal` | Opt-in(`allowDispatch: true`, `readOnlyHint: false`): 라이브 Model의 공개 Signal을 JSON 인수로 실행(`devtools-dispatch` 원인 태깅) |
| `export_session` | 세션 스냅샷을 JSON 파일로 저장 |

`inspect_model`에 `path`를 주면 반환 링크에 해당 필드 경로가 함께 들어갑니다. Inspector 화면에서는 ◎ 버튼으로 필드를 선택한 뒤 **Copy Agent Context**를 눌러 위치를 공유할 수 있습니다. 동적 키도 경로의 일부로 담기며 필드 값 자체는 링크에 포함되지 않습니다. 현재 스냅샷 바깥의 필드는 `unavailable`로 표시됩니다.

> **UI 딥링크 (`uiPath`)**: `inspect_model`, `get_timeline_events`, `get_evaluation_reasons`, `trace_causality`, `get_diagnostics_summary`, 실험 진단 도구 5종, `dispatch_signal` 응답 최상위에는 호스트 포트나 토큰을 노출하지 않는 상대 경로 `uiPath`(예: `?tab=causality&model=3&op=42&dir=backward`)가 포함되어 `behavon-devtools-ui`나 `behavon-devtools-app`에서 해당 실행 지점을 바로 열 수 있습니다.

## MCP 프롬프트

| 프롬프트 | 용도 |
| --- | --- |
| `diagnose-error` | Model 종료 오류나 Signal/Slot 예외 원인 진단 절차(`get_failure_context`부터) |
| `trace-unexpected-update` | 예상치 못한 재평가 원인과 필드 단위 Diff 추적 절차 |
| `audit-performance` | 이상 현상, 멈춘 작업, 단계별 시간, 느린 Model, 낭비 평가, 재시도 루프, 중복 연결 점검 절차 |

## MCP 리소스

| 리소스 URI | 용도 |
| --- | --- |
| `behavon://sessions` | 연결된 실시간 세션, 불러온 오프라인 세션, 브리지 주소 JSON 조회 (`{ bridgeEndpoint, sessions }`) |
| `behavon://docs/overview` | Behavon 핵심 개념 및 DevTools MCP 디버깅 절차 요약 |
| `behavon://docs/hooks` | Behavon Hook 필수 규칙 및 내장 Hook 목록 요약 |

## QA 실행 검증

업무 완료 후 아래처럼 독립적인 기대값으로 화면과 모델을 각각 검사합니다. MCP 도구 `inspect_model`에 expected를 주면 sessionId와 path가 필수입니다. 누락·마스킹·절단으로 확인할 수 없는 값은 unavailable입니다. 두 조회는 순차 실행되므로 상태가 안정된 시점에 사용하세요.

```ts
import { checkQaTarget, compareQaStep, evaluateQaRegression } from "behavon-devtools-mcp";
const result = await checkQaTarget(client, { sessionId, modelId, path: "output.stock", expected: 5 }, readStock);
const diff = compareQaStep(left, right);
const verdict = evaluateQaRegression([result.outcome, diff.comparable ? diff.right.phase : undefined], samplesMs, conditions, baseline);
```

left와 right는 각각 { session, step }입니다. 선택한 단계에서 직접 확인한 state { key, path, value }를 함께 주면 같은 업무 키와 경로의 스칼라 값을 비교합니다. 이력이 끊기면 비교를 보류합니다. 이벤트 종류의 순서는 해당 구간 전체 기준입니다. includeValuesAtExport는 저장 당시 설정입니다.

필수 검사 누락은 undefined로 전달합니다. conditions에 입력·장비·빌드·계측 설정을 명시합니다. 승인된 baseline { approvedId, conditions, minimumSamples, p95Ms, toleranceMs }을 별도로 관리하세요. 조건 일치와 표본 수를 확인한 뒤 p95가 기준과 허용치의 합을 넘으면 regression입니다. 기본 기준선과 자동 갱신은 없습니다.
