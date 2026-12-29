# behavon-devtools-ui

[English](./README.md) | 한국어

Behavon 및 `behavon-query`를 위한 독립 실행형 웹 인스펙터 UI 및 HTTP + WebSocket 브리지 호스트입니다. 소스맵 또는 원본 소스가 있으면 각 Hook의 소스 변수 이름을 Hook 번호 옆에 자동으로 표시합니다.

## 설치

Causality는 라이브·오프라인 모두 최근 이벤트보다 그래프 노드·이벤트·원인의 Hook 이름을 우선 조회합니다. 스냅샷당 캐시에 없는 Model을 최대 32개 조회하며 보존된 이름이 없으면 Hook 번호만 표시합니다. Refresh는 선택한 원격 세션도 ping하여 다음 제어에 쓸 기록 revision을 갱신합니다. 최신 피어는 단일 세션 상태 변경을 전파하며 구버전 소비자는 Refresh 복구를 위해 업그레이드가 필요할 수 있습니다.

```sh
npm install -D behavon-devtools-ui
```

`behavon`과 같은 버전을 쓰세요. Node.js 24 이상이 필요합니다.

## 빠른 시작

1. 인스펙터 UI 서버 실행(기본 UI 주소 `http://127.0.0.1:9229`, 브리지 수신 `ws://127.0.0.1:9229`). 토큰이 붙은 브리지 주소를 출력합니다:

```sh
npx behavon-devtools-ui --token my-dev-token
```

2. 브라우저 또는 Node.js Behavon 애플리케이션을 개발 환경이나 명시적으로 선택한 `behavon-qa` 빌드에서 그 주소로 연결:

```ts
if (import.meta.env.DEV) {
  const { connectInspectionBridge } = await import("behavon/inspector");
  connectInspectionBridge({
    uiHostUrl: "ws://127.0.0.1:9229/?token=my-dev-token",
    sessionLabel: "my-app",
  });
}
```

3. 또는 `http://127.0.0.1:9229` 화면 상단의 **Import JSON** 버튼으로 내보낸 `ExportedInspectionSession` 파일을 브라우저에서 오프라인으로 바로 분석할 수 있습니다.

## 옵션

| 옵션 | 뜻 |
| --- | --- |
| `--host <host>` | 호스트. 기본값 `127.0.0.1` 또는 `BEHAVON_DEVTOOLS_HOST`(비었으면 기본값). 빈 `--host`는 오류. 루프백이 아닌 주소는 암호화되지 않은 HTTP를 그 네트워크에 열므로 신뢰하는 네트워크에서만 쓴다 |
| `--port <port>` | UI와 브리지 포트. 기본값 `9229` 또는 `BEHAVON_DEVTOOLS_PORT` |
| `--token <token>` | 앱이 연결할 때 내야 하는 토큰(`BEHAVON_DEVTOOLS_TOKEN` 환경변수도 지원). 기본값: 실행할 때마다 새로 만든 임의의 토큰 |
| `--offline <file>`, `-f <file>` | 내보낸 세션 파일을 불러옴. 여러 번 쓸 수 있음 |
| `--no-static` | 정적 UI 파일 제공을 끔(API·WebSocket 브리지만 제공, `devtools-app` 사이드카용) |
| `--json-ready` | 서버 리스닝 완료 시 한 줄 JSON 준비 메시지를 stdout에 출력 |
| `--exit-on-stdin-eof` | stdin이 닫히면 종료(고아 사이드카 프로세스 방지용) |
| `--server-name <name>` | 로그와 프로토콜 불일치 안내에 표시되는 서버 이름 지정 |
| `--peer-role <host\|consumer>` | PQC `v2` 원격 피어 전송 활성화(`host`: 로컬 세션 공유, `consumer`: 원격 세션 조회) |
| `--peer-listen <[host:]port>` | 피어 WebSocket 리스너 바인드(`host-listen` 또는 `consumer-listen`, 예: `0.0.0.0:9231`); 기본 포트 9231 |
| `--peer-connect <ws://...>` | 원격 피어 WebSocket URL로 아웃바운드 연결(`host-reverse` 또는 `consumer-connect`, 예: `ws://host:9231/peer`); 상대 리스너의 실제 포트 사용 |
| `--peer-token <secret>` | PQC `v2` 피어 공유 사전키(8자 이상, `BEHAVON_DEVTOOLS_PEER_TOKEN` 환경변수도 지원) |
| `--peer-pair` | `--peer-listen`과 함께: 상대 피어에 넣을 일회용 페어링 URI(5분 유효)를 출력합니다. 리스너는 토큰 없이 시작할 수 있고, 페어링이 토큰을 발급합니다 |
| `--peer-await-pairing` | `--peer-listen`과 함께: 저장된 토큰 없이 리스너를 띄우고 로컬 HTTP API(`POST /api/peer/pair/start`)를 통한 페어링 제안 생성을 대기합니다 |
| `--peer-advertise <ws://host:port/peer>` | 페어링 URI에 넣을 주소. 모든 주소(`0.0.0.0`, `::`)에서 리슨할 때 필수 |
| `--peer-pair-uri <uri>` | URI의 리스너와 페어링하고, 발급된 키를 저장한 뒤 접속합니다(`host`는 역방향 접속, `consumer`는 접속) |
| `--peer-forget` | 주어진 `--peer-listen` 또는 `--peer-connect` 주소의 저장된 키를 지우고 종료합니다 |
| `--peer-label <label>` | 원격 측에 표시할 이 피어 노드의 라벨 |
| `--block-after-delayed <n>` | IP를 차단 목록에 올리기까지 연달아 허용하는 지연 차단 대상 실패(틀린 토큰, 다른 버전, 시간 초과) 횟수(기본 3); 1~1,000,000의 정수 |
| `--block-after-permanent <n>` | IP를 차단 목록에 올리는 영구 차단 대상 실패(Behavon 형식이 아닌 데이터) 횟수(기본 1); 1~1,000,000의 정수 |

표에 없는 인자와 값이 빠진 옵션은 stderr에 그 인자를 적고 종료 코드 1로 끝납니다. `--`로 시작하는 값은 `--opt=value` 꼴로 넘깁니다(토큰은 `BEHAVON_DEVTOOLS_TOKEN`으로도 넘길 수 있습니다).

## Node에서 쓰기

CLI 대신 Node.js 코드에서 서버를 띄울 수 있습니다. `port: 0`은 빈 포트를 고릅니다. 출력된 첫 주소는 브라우저로 열고, 두 번째 주소는 앱의 `uiHostUrl`에 넣습니다.

```ts
import { once } from "node:events";
import { createDevToolsUiServer } from "behavon-devtools-ui";

const server = createDevToolsUiServer({ port: 0, token: "my-dev-token" });

try {
  const { httpUrl, bridgeUrls } = await server.start();
  console.log(`${httpUrl}/#token=${server.token}`, bridgeUrls[0]);
  await once(process, "SIGINT");
} finally {
  await server.stop();
}
```

`stop()`은 이미 시작된 장기 통계 쓰기를 기다린 뒤 연결과 포트를 닫습니다.

같은 프로세스의 수집기는 `server.registerCollectorSession(collector, { label })`로 등록합니다. 이 세션은 이후 기록도 보여 주고 기록 제어도 받습니다. `server.loadOfflineSession(session, label)`은 내보낸 시점의 데이터를 읽기 전용으로 보여 줍니다. 서버를 멈춰도 등록한 수집기는 계속 기록하므로, 다 쓴 뒤 `collector.disconnect()`를 직접 호출하세요.

장기 통계 파일을 직접 다룰 때는 `createLongTermStatsStore({ statsDir })`를 씁니다. `statsDir`를 생략하면 `defaultLongTermStatsDir()`(사용자 설정 폴더의 `behavon-devtools/long-term-stats`)를 씁니다. 실행 중인 UI 서버도 기본으로 이 폴더에 쓰므로, 따로 기록하려면 다른 폴더를 지정하세요. 파일 이름은 라벨로 만든 키를 쓴 `<키>.jsonl`과 `<키>.checkpoint.json`이며, 키는 `sanitizeStatsStorageKey(label)`로 확인합니다. 라벨이 없으면 `default`입니다. `recordLiveSnapshot()`을 기다리지 않고 호출했다면 종료 전에 `await store.flushAll()`로 남은 쓰기를 기다리세요.

## 장기 통계 저장

**단일 기록자 로컬 파일 영속화**: `behavon-devtools-ui`(및 `behavon-devtools-app`의 내장 UI 사이드카)는 세션별 보고서를 사용자 설정 폴더 아래 `behavon-devtools/long-term-stats/<key>.jsonl`과 원자적 체크포인트 `<key>.checkpoint.json`에 단독으로 기록·압축하며(손상된 마지막 줄은 건너뛰고 `corruptLineCount`에 표시, 30일·200회 보존), `behavon-devtools-mcp`는 라이브 브리지와 디스크 기록을 읽기 전용으로 병합해 조회합니다. `<key>`는 세션의 `sessionLabel`에서 정해지므로 라벨이 통계 파일을 가릅니다. 영문·숫자와 `._-`만으로 된 64자 이하 라벨은 그대로 키가 되고, 그 밖의 라벨(한글·공백 등 다른 문자, 양끝의 `._-`, 64자 초과)은 읽을 수 있는 부분 뒤에 라벨 전체의 해시 12자를 붙인 키가 됩니다(예: `app-주문` → `app-b81461520427`, 읽을 수 있는 부분이 없으면 `label-…`). 라벨이 없으면 `default`입니다. 대소문자를 구분하지 않는 디스크(Windows·macOS 기본값)에서는 대소문자만 다른 라벨(`App`과 `app`)이 한 통계 파일을 씁니다.

## 알아 둘 것

- `"production"` export 조건(`dist/prod/`)으로 해석되거나 `process.env.NODE_ENV`가 `"production"`이면(Node.js에서, 또는 번들러가 운영 빌드에서 이 값을 바꿔 넣은 경우) `connectInspectionBridge`는 소켓을 열지 않고, 직접 만든 collector도 기록하지 않습니다. `"production"` 조건이나 `process.env.NODE_ENV` 치환이 없고 `process` 전역도 없으면 bridge는 켜진 채로 있습니다. 위처럼 개발 환경에서만 불러오면 inspector 코드도 운영 번들에 들어가지 않습니다.
- collector는 기본적으로 Hook 상태, Input, Output, action을 직렬화해 이 서버로 보냅니다. 민감한 값을 감추려면 `collectorOptions: { captureValues: (value) => ... }`를 넘기고 가린 값을 반환하세요.
- 앱은 `uiHostUrl`(기본값 `ws://127.0.0.1:9229`, TLS 프록시 경유 시 `wss://`도 지원)로 이 서버에 연결합니다. 브리지는 `behavon-devtools-bridge/v2` 하이브리드 PQC(**X25519 + ML-KEM-768 + salted `scrypt` PSK + ChaCha20-Poly1305**)로 보호됩니다. 최소 8자 이상의 토큰은 Upgrade URL에서 제거되어 원문이나 무솔트 URL 해시로 전송되지 않으며, 연결 직후 rate-limit이 적용된 PQC 핸드셰이크에서 인증합니다. `--token`을 주지 않으면 실행할 때마다 32자 임의 토큰이 생성됩니다. 9228은 `behavon-devtools-mcp`가 씁니다.
- HTTP API(`/api/...`)는 동일한 API 토큰(`Authorization: Bearer <token>` 또는 `X-Behavon-Token: <token>`)을 요구하며 크로스 오리진 브라우저 요청은 거부(`403`)합니다. 시작 시 출력되는 `http://.../#token=...` 주소로 열면 UI가 토큰을 `sessionStorage`에 저장하고 주소창에서 제거하며, 토큰이 없으면 `401` 시 입력창이 표시됩니다. 브라우저가 `sessionStorage` 저장을 거부해도 링크의 토큰은 열려 있는 페이지에서 그대로 쓰이며, 저장되지 않았다는 안내가 표시됩니다. 새로고침한 뒤에는 링크를 다시 열거나 입력창에 토큰을 넣어야 합니다. 브라우저가 주소 변경을 거부하면 주소를 공유하기 전에 주소창을 확인하라는 안내가 표시됩니다. **Copy Deep Link URL**로 만든 링크에는 토큰이 들어가지 않습니다. 유효한 토큰이 있으면 DNS 호스트명이나 HTTPS 리버스 프록시 경유 요청도 허용됩니다.

## 원격 PQC v2 피어 연동 (`behavon-devtools-peer/v2`)

평문 HTTP 노출이나 nginx·TLS 인증서 없이 다른 머신의 Behavon 앱을 원격으로 조회하려면, 내장 PQC v2 피어 채널(`X25519 + ML-KEM-768 + scrypt PSK + ChaCha20-Poly1305`)로 두 DevTools 노드를 직접 연결하세요:

```bash
# 머신 A (Host — Behavon 앱 실행 측): 정방향 B → A 리스너 오픈 (기본 9231)
npx behavon-devtools-ui --peer-role host --peer-listen 0.0.0.0:9231 --peer-token my-peer-secret --peer-label staging-a

# 머신 B (Consumer — 개발자 PC): 머신 A로 아웃바운드 접속
npx behavon-devtools-ui --peer-role consumer --peer-connect ws://<machine-a>:9231/peer --peer-token my-peer-secret

# 역방향 (A → B, 머신 A가 방화벽/NAT 뒤에 있을 때):
# 머신 B: npx behavon-devtools-ui --peer-role consumer --peer-listen 0.0.0.0:9231 --peer-token my-peer-secret
# 머신 A: npx behavon-devtools-ui --peer-role host --peer-connect ws://<machine-b>:9231/peer --peer-token my-peer-secret
```

- 외부 피어 포트는 `/peer` WebSocket 업그레이드만 허용하며(원문 `?token=` 쿼리는 `400`, 일반 HTTP 요청은 `426 Upgrade Required`로 즉시 거부), 연결 후 rate-limit이 적용된 PQC v2 핸드셰이크로 피어를 인증합니다. 실패한 접속은 IP별로 세어 지연 차단(`429`)을 거쳐 차단 목록 파일(`403`)에 오릅니다([접속 차단](../../docs/ko/api/inspector.md#접속-차단과-접속-기록) 참고). 인증 전에 64 KiB를 넘는 프레임은 1009로 닫습니다. 인증된 피어의 프레임 한도는 32 MiB입니다. 피어 하나가 연결된 동안 새 업그레이드는 `503`으로 거부됩니다. 인증 전에 리스너가 1008로 거부한 다이얼러는 그 사유를 보여 주고, 설정을 다시 적용할 때까지 재접속하지 않습니다. 단, 인증 시간 초과는 다시 접속합니다. `403`·`429`·`503`으로 거절되면 그 사유를 보여 주며 계속 다시 접속합니다. `--peer-connect`는 기본 `ws://`와 선택적 `wss://`(TLS 리버스 프록시용, 사설 CA 사용 시 `NODE_EXTRA_CA_CERTS` 설정)를 모두 지원합니다.
- 로컬 제어 엔드포인트 `GET /api/peer/status`, `POST /api/peer/config`(로컬 API 토큰 인증 적용)를 통해 기존 세션을 끊지 않고 실행 중 피어 설정을 동적으로 전환할 수 있습니다.
- 단독 `behavon-devtools-ui`, 단독 `behavon-devtools-mcp`, `behavon-devtools-app` 간 완전히 동일한 프로토콜로 상호 운용됩니다.

### 공유 토큰 대신 페어링

피어 토큰을 정해서 복사하는 대신 한 번 페어링할 수 있습니다. 리스너가 일회용 제안을 열고, 상대 피어가 그것을 붙여 넣습니다:

```bash
# 리스너(여기서는 머신 A, host)
npx behavon-devtools-ui --peer-role host --peer-listen 0.0.0.0:9231 --peer-pair --peer-advertise ws://<machine-a>:9231/peer
# 출력: Pairing URI (valid once, until …): behavon-peer-pair:?url=…&secret=…&exp=…

# 상대 피어(머신 B, consumer)
npx behavon-devtools-ui --peer-role consumer --peer-pair-uri 'behavon-peer-pair:?url=…'
```

- URI에는 페어링 핸드셰이크를 인증하는 256비트 비밀이 들어 있습니다(같은 PQC v2 핸드셰이크에서 이 비밀을 PSK로 씁니다). 신뢰하는 경로로 상대 피어에게만 전달하세요. 한 번만 쓸 수 있고, 5분 뒤 만료되며, 실패한 핸드셰이크는 접속 차단 규칙을 받고, 모든 IP를 합쳐 다섯 번 실패하면 폐기됩니다.
- 그 채널로 리스너가 새 256비트 피어 키를 발급합니다. 이어서 양쪽이 여섯 자리 코드(`123 456`)를 출력합니다. 두 코드를 비교하세요. 코드가 다르면 다른 누군가가 제안에 응답한 것이므로 키를 지우고 다시 페어링하세요.
- 키는 사용자 설정 폴더(Windows `%APPDATA%`, macOS `~/Library/Application Support`, 그 밖에는 `$XDG_CONFIG_HOME` 또는 `~/.config`; `BEHAVON_DEVTOOLS_CONFIG_DIR`로 변경 가능)의 `behavon-devtools/peer-keys.json`에 저장됩니다. 같은 `--peer-listen` 또는 `--peer-connect` 주소로 다시 시작하면 `--peer-token` 없이 이 키를 씁니다. 경로가 없는 `--peer-connect` 주소(`ws://host:port`, `ws://host:port/`)와 `token` 쿼리가 붙은 주소(`ws://host:port/peer?token=…`)는 `/peer` 주소와 같은 주소로 봅니다. `/peer/`처럼 접속 URL이 달라지는 주소는 다른 주소입니다. 저장된 키가 없으면 찾은 주소를 밝혀 `No stored peer key for connect ws://host:port/peer. Pass --peer-token or pair again.` 오류를 냅니다. Unix에서는 파일이 모드 `0600`으로 만들어지고, Windows에는 이런 모드가 없어 프로필 폴더의 기본 ACL에 의존합니다.
- `--peer-token`과 `BEHAVON_DEVTOOLS_PEER_TOKEN`이 저장된 키보다 우선합니다. `--peer-forget`은 저장된 키를 지웁니다.
- HTTP API(로컬 API 토큰): `POST /api/peer/pair/start`(`{ url?, ttlMs? }`), `POST /api/peer/pair/cancel`, `POST /api/peer/pair/accept`(`{ pairingUri, role: "host" | "consumer", label? }`), `GET /api/peer/token`. `GET /api/peer/status`의 `pairing`에 제안 상태가 나옵니다.

## 이 패키지를 개발할 때

저장소를 clone한 곳에서:

```sh
npm run build
npm start
```

## 주요 화면

- **Model Explorer 및 최근 활동 배지**: 활성·종료된 Model 인스턴스 목록과 가장 최근 요청 묶음의 진입(`ENTRY`)·갱신(`UPDATED`)·롤백(`ROLLED BACK`) 배지 및 원인 요약 표시.
- **Model Inspector**: 확정된 Input/Output, 모든 Hook 상태(`useState`, `useLabelState`, `useArrayState`, `useFuture`, `useResource`, 규칙·후보·전이 다이어그램을 포함한 `useMachine` 등), Port·Snapshot, 이전 커밋 대비 **Diff** 강조, **데이터 검색(자동 펼침)**, **Watch** 경로 고정 및 재평가 원인(Evaluation Reasons) 조회.
- **Watch 기본값**은 [브리지의 `viewDefaults`](../../docs/ko/api/inspector.md#watch-기본값을-코드로-지정하기)에 지정합니다. 선언한 경로는 **Declared**로 표시되며 Timeline에서 Watch Signal 하나도 미리 선택할 수 있습니다.
- **소스 위치**는 데스크톱 앱에서 라이브 세션을 볼 때 열 수 있습니다. 브라우저 UI와 내보낸 세션에서는 에디터 버튼이 표시되지 않습니다.
- **Execution Timeline**: 런타임 이벤트 및 외부(`behavon-query`) 연산의 순서별 타임라인, `model-committed` 출력 Diff 미리보기, 시퀀스 **Focus Window** 구간 필터, 런타임 **버퍼·깊이(Buffer / Depth)** 설정, 그리고 Model 수명 막대와 **Watch Signal** 플롯 트랙을 제공하는 **Lifecycle & Signals** 뷰.
- **Causality (DAG / UML Sequence / UML Timing)**: 역방향("왜 재평가되었는가?") 및 정방향("이 요청이 어디까지 파급되었는가?") 추적 결과를 세 가지 다이어그램으로 전환하여 조회:
  - **2D 인과 DAG**: 다중 원인 합류·분기 및 외부/미관측 경계 시각화.
  - **UML 시퀀스 다이어그램 (`UML Sequence`)**: 생명선(`External / View`, 참여 `Model #id`, `[behavon-query]` 등 외부 시스템), 동기 Activation Bar, 호출·반환·예외 화살표 및 `Microtask Scheduler Flush` 경계선 표시.
  - **UML 타이밍 다이어그램 (`UML Timing`)**: Model 및 외부 트랙별 `Idle`(`IDL`)·`Queued`(`QUE`)·`Active`(`ACT`: Dispatch / Evaluating / Effect) 디지털 스텝 파형, 상태 구간 리본, 트랙 간 전이 화살표, 유휴 대기 구간 압축(`Compress Idle Gaps`) 토글 제공.
- **Relationship Graph**: 정적 구조 배선(`useModel`, `usePort`, 3자 `useConnect`, `useListen`, `useRules` 입력, `useSnapshot`, External Store, `useModel`로 이어진 Model은 점선 상자 하나로 묶어 표시) 위에 선택적으로 켜고 끌 수 있는 **최근 활동 및 원인 오버레이**를 제공하여, 요청 진입·갱신·롤백 Model과 실제 활성화된 간선을 강조하고 클릭 한 번으로 Causality DAG로 이동.
- **Signal Structure**: 선택한 Model 하나의 Signal·Slot·Listener·규칙과 그 연결을 한 그림으로 표시.
- **Signals & Transactions**: 중첩 Signal → Slot 전달 트리와 다중 Model Transaction 확정·롤백 상태 변경 비교.
- **Problems / Performance**: 전체 수집 버퍼 기준 느린 Model 랭킹, 낭비 확정(`outputChanged === false`), 평가 오류·재시도, 중복 활성 Signal → Slot 연결 경고, 상위 Signal 빈도 집계 및 Inspector/DAG 바로가기 제공. 그 위의 실험 절은 이상 현상(Trace 포함), 미완료·정체 작업, 최근 실패와 **Copy AI Failure Brief** 버튼, `useMemo` 적중률을 포함한 단계별 시간, 그리고 **장기 실행 분포 및 누수 추세 분석(`Long-Term Distribution & Leak Analysis`)**(`p50 · p90 · p95 · mean · σ · max`, `<=0.1ms` 타이머 해상도 카운트, 인과 **Spike Trace** 바로가기, IO 대기 분포, 앱 재시작 간 `behavon-devtools/long-term-stats/`에 영속 병합되는 관리 대상 누수 추세)을 보여 줍니다. 탭 배지에는 지금 진행 중인 경고 이상 현상 수가 더해집니다. 라이브 세션에는 **Track Disposed Access** 스위치와 장기 누적 **Start / Stop / Reset**(경량 캡처 모드 포함) 제어기가 있습니다. 연결된 behavon이 지원하지 않는 쿼리의 절은 숨깁니다.
- **작업 편의 기능**: 탭·필터 문맥 영속화(`localStorage`), **Command Palette**(`Ctrl+K` / `Cmd+K`), URL **딥링크**(`?tab=...&model=...&op=...`) 및 **Copy Agent Context**, **다크 / 라이트 / 시스템 테마** 전환, opt-in(`allowDispatch: true`) 공개 Signal 수동 실행. 복사는 Clipboard API를 쓰고, 그것이 없거나 거부되면 임시로 만든 보이지 않는 입력란을 거칩니다. 이 입력란은 결과와 관계없이 다시 제거됩니다. 두 방법 모두 안 되면 버튼에 **Copy failed**가 표시됩니다. 독립 실행 UI에서는 딥링크가 곧 페이지 주소이므로 주소창에서 복사할 수 있습니다.

## QA 보고서

문제 필드나 이벤트를 선택하고 QA Report에서 재현 단계, 기대 결과, 실제 결과를 입력합니다. 기본 파일에는 진단 위치와 기록 상태가 포함됩니다. Import JSON으로 열고 같은 앱이 연결되어 있으면 위치로 이동합니다. Attach full session을 선택하면 보관 이력 전체와 현재 모델 스냅샷을 저장해 오프라인으로 엽니다. 삭제된 이벤트는 복원되지 않습니다. 직접 입력한 설명은 자동으로 가려지지 않으므로 첨부와 함께 공유 전에 확인하세요.
