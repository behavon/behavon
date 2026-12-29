# Behavon DevTools 앱 (`packages/devtools-app`)

[English](./README.md) | 한국어

Behavon DevTools 웹 UI, 독립 실행형 Node 24 SEA UI 사이드카 서버, 독립 실행형 Node 24 SEA MCP 서버 바이너리를 하나로 묶은 크로스플랫폼(Windows · macOS · Linux) Tauri v2 데스크톱 앱입니다.

## 디버그와 릴리즈

UI·MCP 서버를 띄우는 방식이 두 가지로 나뉩니다.

- **디버그(개발)**: UI·MCP 서버를 **따로 띄우고** 앱이 거기에 붙습니다. `npm run dev:all`이 `devtools-ui`와 `devtools-mcp` 서버를 모두 띄운 뒤 `tauri dev`에 `BEHAVON_DEVTOOLS_ATTACH_UI_URL`/`TOKEN`, `BEHAVON_DEVTOOLS_ATTACH_MCP_URL`/`TOKEN`으로 연결합니다. 이 환경변수가 없으면 디버그 빌드는 로컬 `devtools-ui`·`devtools-mcp` 개발 CLI를 직접 띄웁니다.
- **릴리즈(단일 실행 파일)**: UI·MCP 사이드카를 **앱 실행 파일 안에 넣습니다**(옆에 따로 두는 바이너리 없음). 실행하면 앱이 무작위 이름의 임시 폴더로 풀어 두 사이드카를 직접 실행하고, 종료 시 병렬로 정상 종료한 뒤 그 폴더를 지웁니다.

### 릴리즈 보호(기본)

번들 사이드카는 빌드 때(`scripts/build-sidecars.mjs`) AES-256-GCM으로 암호화해 `include_bytes!`로 임베드합니다. 실행 시 앱은

- 복호화하면서 무결성을 검증하고(GCM 인증 태그 **와** 원본의 SHA-256 명시 대조) — 변조되거나 잘린 번들은 실행을 거부합니다;
- 무작위 임시 폴더로 풀고 두 서버를 `127.0.0.1` + 독립 토큰 뒤에 두며, 종료 시 그 폴더를 지웁니다(이전 실행이 비정상 종료로 남긴 폴더는 다음 실행이 지웁니다);
- 소스맵·주석 없이 최소화한 사이드카 JS를 넣습니다.

이는 번들 서버를 그냥 열어 보거나 꺼내거나 바꿔치기하는 것을 막습니다. 다만 **결심한 역공학까지 막지는 못합니다**: 실행하려면 임시 폴더로 풀어야 하므로 복호화 키가 실행 파일 안에 있어야 하고(XOR 난독화), 디스어셈블러로 복원할 수 있습니다. 임시 폴더로 푸는 방식의 한계입니다.

## 기능

- **별도 npm 설치 없이 바로 실행**: 데스크톱 앱을 열면 내장된 Behavon DevTools UI, 로컬 UI 브리지 사이드카, 로컬 MCP Streamable HTTP 사이드카가 바로 동작합니다.
- **시작 중 화면**: 창은 뜨자마자 응답합니다. 내장 서버가 백그라운드에서 시작되는 동안 "Starting the local servers…"를 보이고 설정 창의 Save를 막으며, 준비되면 Inspector가 스스로 읽어 옵니다.
- **설정 화면 (상단 `Settings` 버튼)**:
  - **Source editor**에서 VS Code, Cursor, Notepad++, 메모장, Visual Studio 또는 Custom을 고릅니다. 라이브 세션에서 Hook 옆 버튼을 누르면 해당 호출 위치가 열립니다. Model 버튼은 위치를 확인할 수 있는 첫 Hook으로 이동합니다. 메모장과 Visual Studio는 파일만 엽니다. 에디터만 변경하면 사이드카 연결은 유지됩니다. 멈춘 로컬 서버가 있으면 그 서버만 다시 시작합니다.
  - **웹앱 프로젝트 폴더**는 처음 열 때 고릅니다. 예를 들어 개발 서버가 `/src/cart.ts`를 제공한다면 `src`의 상위 폴더를 선택하세요. 앱은 서버 주소별로 선택을 기억합니다. 프로젝트가 바뀌면 설정에서 연결을 지우고 다시 여세요.
  - **Custom**에는 실행 파일의 절대 경로와 `{file}` 인자를 입력합니다. 공백이 있는 경로는 따옴표로 감싸세요. `{line}`, `{column}`은 1부터 시작합니다. Windows에서는 배치 파일 대신 편집기의 `.exe`를 지정하세요. 심볼릭 링크나 정션을 거치는 경로도 그대로 쓸 수 있습니다. UNC 경로와 네트워크 드라이브는 지원하지 않습니다.
  - **UI · MCP 로컬 사이드카 독립 제어 (`127.0.0.1`)**: UI 사이드카(기본 포트 `9229`, `uiToken`)와 MCP Streamable HTTP 사이드카(기본 포트 `9228`, `mcpToken`)를 각각 독립적으로 켜고 끄며, 토큰(최소 8자)도 따로 관리·재생성합니다. 기존 단일 토큰 `settings.json`은 자동으로 마이그레이션됩니다(`uiToken`은 기존 토큰 승계, `mcpToken`은 새 토큰 생성). 시작할 때 `settings.json`을 읽거나 해석·검증하지 못하면 파일은 그대로 두고 저장하지 않는 기본값으로 기동하며, 상단 오류 막대에 파일 경로와 사유를 보여 줍니다. 파일을 고친 뒤 앱을 다시 시작하세요(설정 창에서 Save하면 그때 새 설정으로 파일을 씁니다).
  - **고정 MCP 클라이언트 설정 JSON (`http://127.0.0.1:9228/mcp`)**: 임시 실행 파일 경로 대신 단독 `behavon-devtools-mcp`와 동일한 Streamable HTTP 설정(`type: "http"`, `url`, `Authorization: Bearer <mcpToken>`)을 원클릭 복사합니다.
  - **원격 피어 (`Remote Peer (PQC v2)`) 탭**: nginx나 TLS 인증서 없이 기본 `ws://`로(또는 TLS 리버스 프록시 뒤 선택적 `wss://`로) 두 DevTools 노드(`app ↔ app`, `standalone ↔ app`, `app ↔ standalone`)를 `behavon-devtools-peer/v2`(`X25519 + ML-KEM-768 + scrypt PSK + ChaCha20-Poly1305`)로 직접 연결합니다. UI 피어(기본 `9231`)와 MCP 피어(기본 `9230`)를 독립 설정하며, 2단계 **역할 → 방향** 선택(정방향 `B→A` / 역방향 `A→B`), 상대편 연결 정보·CLI 원클릭 복사, 실시간 상태 배지, 그리고 사이드카 재시작 없는 동적 `off ↔ on` 전환(`POST /api/peer/config`)을 제공합니다.
  - **페어링**: 리슨 방향에서는 피어 토큰을 비워 두고 **Start Pairing**을 눌러 일회용 URI(256비트 비밀, 5분, 1회)를 받고, 접속 방향에서는 그 URI를 붙여 넣고 **Pair**를 누릅니다. 양쪽에 비교할 여섯 자리 코드가 표시되고, 발급된 256비트 키가 토큰 칸에 채워지며 **Save**로 저장됩니다. **Forget Key**는 키를 지웁니다. 키가 든 설정 파일은 Unix에서 모드 `0600`으로 만들어지고, Windows는 프로필 폴더의 기본 ACL에 의존합니다.
  - **복사 버튼**: 각 **Copy** 버튼은 결과를 **Copied** 또는 **Copy failed**로 표시하고, 같은 내용을 설정 창의 상태 줄로도 알려 보조기술에서 확인할 수 있습니다. 복사가 진행 중일 때 누른 클릭은 무시됩니다. 실패하면 다시 눌러 재시도하거나, 버튼 옆에 표시된 내용을 직접 선택해 복사합니다. 내용이 바뀌면(토큰 재생성, 새 페어링 URI) 표시는 사라집니다. 스니펫과 페어링 URI에는 토큰이나 일회용 비밀이 들어 있으므로 필요한 곳에만 붙여 넣습니다.
  - **키보드**: 설정 창을 열면 포커스가 창 안으로 옮겨지고, **Escape**는 헤더의 **Close**와 같게 창을 닫으며(한글 등 조합 중에는 무시), 설정을 적용하는 동안에는 어느 쪽으로도 닫히지 않습니다. 닫으면 포커스가 창을 연 버튼으로 돌아갑니다.
  - **Block After Delayed Failures / Block After Permanent Failures**: 기본값은 **3 / 1**이며 각각 **1~1,000,000의 정수**입니다. UI와 MCP의 bridge·peer 접속에 적용됩니다. 사용자 설정 폴더의 `behavon-devtools/blocked-ips.txt`에서 해당 IP 줄을 삭제하면 차단이 해제됩니다(앱 프로파일 간 공유). [접속 차단과 접속 기록](../../docs/ko/api/inspector.md#접속-차단과-접속-기록)을 참고하세요.
  - **멀티 인스턴스 프로파일 인자 (`--profile <name>`)**: `--profile <name>`(`[A-Za-z0-9_-]+`)을 넘기면 `<app_config_dir>/profiles/<name>/settings.json`으로 설정이 격리되고 창 제목에 `[<name>]`이 표시되어 같은 PC에서 `app ↔ app` 원격 피어를 동시에 실행·테스트할 수 있습니다.
- **크로스플랫폼 사이드카 관리**: `--json-ready`와 `--exit-on-stdin-eof`(UI는 `--no-static` 포함)로 Windows·macOS·Linux 모두에서 앱 종료 시 두 사이드카를 병렬로 깔끔히 종료하며, 포트 충돌(`EADDRINUSE`) 시 두 사이드카를 이전 설정으로 원자적 롤백합니다.
- **작업 편의 기능 및 테마**: Inspector UI와 `SettingsModal` 전반의 **다크 / 라이트 / 시스템 테마** 전환, 작업 문맥 영속화, 장기 실행 분포·누수 추세 기록의 단일 기록자 로컬 저장(`behavon-devtools/long-term-stats/`, UI 사이드카가 기록하고 MCP 사이드카가 읽기 전용으로 공유 조회), `Ctrl+K` / `Cmd+K` Command Palette, 그리고 `--no-static` 로컬 모드에 맞는 상대 쿼리 딥링크(`?tab=...`)를 지원합니다.

## 개발 및 빌드

필수 도구: Node.js >= 24, Rust 툴체인(`rustc`/`cargo`), Tauri v2 OS별 WebView 의존성.

```sh
cd packages/devtools-app
npm install
npm run build:sidecars   # 현재 OS용 esbuild + Node 24 SEA UI·MCP 사이드카 및 암호화 임베드 번들 생성
npm test                 # typecheck + 프런트엔드 빌드 + Vitest(UI·MCP SEA E2E 포함) + cargo test
npm run tauri:build      # OS별 단일 실행 파일 / 인스톨러 생성(사이드카 내장)

# 디버그: UI·MCP 서버를 따로 띄우고 앱을 연결해 한 번에 실행
npm --prefix ../devtools-ui run build
npm --prefix ../devtools-mcp run build
npm run dev:all
```

`build:sidecars`는 평문 SEA 바이너리를 `src-tauri/binaries/`(E2E 스모크 테스트용)에, AES-256-GCM 암호화 복사본과 `src-tauri/embedded/manifest.rs`(릴리즈 빌드 임베드용)를 함께 생성합니다. 두 디렉터리는 자동 생성되며 git에 포함되지 않습니다.

기본 테스트에서는 빌드되지 않은 사이드카의 검사를 건너뜁니다. Linux CI처럼 두 바이너리를 모두 필수로 검사하려면 빌드 후 저장소 루트에서 다음 명령을 실행하세요. 앱의 Vitest 설정으로 UI와 MCP를 각각 실행합니다.

```sh
BEHAVON_REQUIRE_SEA_SIDECARS=1 npm --prefix packages/devtools-app run test:frontend -- tests/sea-sidecar-smoke.test.ts
```

`cargo test`는 디버그 프로필이라 사이드카와 프런트엔드를 내장하는 릴리즈 전용 코드를 컴파일하지 않습니다. 그 코드는 저장소 루트에서 다음 순서로 확인합니다. `check:rust:release`는 `build:frontend`와 `build:sidecars`의 생성물이 먼저 있어야 하고 `npm test`에는 포함되지 않습니다.

```sh
npm --prefix packages/devtools-app run build:frontend
npm --prefix packages/devtools-app run build:sidecars
npm --prefix packages/devtools-app run check:rust:release
```

이 명령은 컴파일만 확인하며 사이드카 복호화, 앱 기동, GUI는 확인하지 않습니다.

> **참고 (미서명 바이너리)**: 로컬에서 빌드한 미서명 실행 파일은 릴리즈 코드 서명 전까지 Windows Defender SmartScreen이나 macOS Gatekeeper 경고가 표시될 수 있습니다.
