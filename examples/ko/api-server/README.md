# 회원 HTTP API 서버 아키텍처

가입·로그인·내 정보 조회를 처리하는 HTTP 서버입니다. Node 내장 `node:http`만 씁니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `api-server` · **분류**: Showcase · 테마별 응용 · **주제**: 서버와 업무 자동화 · **환경**: 브라우저 시뮬레이션 (Node 원본 제공)
- **언제 보는가**: React 없이 Node.js HTTP 게이트웨이·인증 서비스·저장소를 Model로 조립하고 역순으로 안전 종료할 때
- **테마 키워드**: `#서버·백엔드·세션` `#다중 모델 조립·배선` `#아키텍처·합성·벤치마크`
<!-- catalog-meta:end -->

1. **목적** — HTTP 요청을 요청 객체(input, reply, reject)로 바꿔 Gateway Signal에서 UserService Slot으로 전달해 가입·로그인·내 정보를 처리합니다.
2. **사용 기능** — `createPort`, `useSignal`, `useSlot`, `usePort`, `useConnect`, `createModel`
3. **선행 지식** — [기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules)](../basic-connect/), [기초: Port 공개와 부분 Snapshot (createPort · useSnapshot)](../basic-port-snapshot/)
4. **실행과 관찰** — 로그인 전 '내 정보 (GET /me)'를 누르면 401 UNAUTHORIZED 응답이 기록됩니다. '회원 가입 (POST /users)'에 이어 '로그인 (POST /sessions)'을 누르면 세션 토큰이 발급됩니다. 다시 '내 정보 (GET /me)'를 누르면 200 응답과 가입한 회원 정보가 반환됩니다.
5. **직접 해보기** — 과제: 비밀번호 변경이나 로그아웃(`DELETE /sessions`) Signal·Slot 쌍을 Gateway·Routes·UserService에 추가해 토큰을 무효화한 뒤 `GET /me`가 401을 반환하게 만들어 보세요.
6. **관련 예제** — [다중 공급자 병렬 견적 비교](../quote-request/), [런타임 규칙 컴파일 주문 워크플로우](../reflective-workflow/), [역할 지향(ROP) 동적 계좌 컨텍스트](../role-oriented-bank/)

## 보여 주는 기능

- HTTP 요청을 요청 객체(`input`, `reply`, `reject`)로 바꿔 공개 Signal(`Gateway`)로 보내고, 연결된 서비스 Slot(`UserService`)이 응답
- Signal은 값을 반환하지 않으므로, 응답은 요청 객체의 `reply`·`reject`로 받음. 처음 온 응답만 쓰고 그 뒤의 응답은 버립니다.
- 각 Signal을 서비스 Slot 하나에만 연결(`Routes`)해서, 요청마다 응답하는 쪽이 하나
- 오류 격리: Slot이 던진 오류는 Signal을 부른 HTTP adapter로 돌아오므로 그 요청만 500으로 끝나고 서버는 계속 동작. 아무도 응답하지 않으면 503.
- 종료 순서: HTTP 서버가 새 요청을 받지 않게 하고 진행 중인 요청이 끝나길 기다린 뒤, `Routes` → `Gateway` → `UserService` → 저장소 순서로 해제

## API

| Method | Path | 인증 | 입력 | 성공 |
| --- | --- | --- | --- | --- |
| `GET` | `/health` | 없음 | 없음 | `200` |
| `POST` | `/users` | 없음 | `email`, `password`(8자 이상), `name` | `201`, 사용자 |
| `POST` | `/sessions` | 없음 | `email`, `password` | `200`, `token`과 사용자 |
| `GET` | `/me` | `Authorization: Bearer <token>` | 없음 | `200`, 사용자 |

실패는 `{ error: { code, message } }`입니다. 잘못된 입력 `400`, 인증 실패 `401`, 이미 가입한 이메일 `409`, 처리 중 오류 `500`, 응답 시간 초과 `503`. 비밀번호가 틀린 경우와 없는 이메일은 같은 응답입니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '회원 HTTP API 서버 아키텍처' 사례를 열고 다음을 해 봅니다.

1. 로그인 전 '내 정보 (GET /me)'를 누르면 401 UNAUTHORIZED 응답이 기록됩니다.
2. '회원 가입 (POST /users)'에 이어 '로그인 (POST /sessions)'을 누르면 세션 토큰이 발급됩니다.
3. 다시 '내 정보 (GET /me)'를 누르면 200 응답과 가입한 회원 정보가 반환됩니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [contracts.ts](./contracts.ts) | 요청 객체(`ApiRequest`), 실패(`ApiFailure`), 사용자 타입, `GatewayPort`. |
| [application.ts](./application.ts) | `Gateway`·`Routes` Model과 조립 함수 `createApplication`. |
| [user-service.ts](./user-service.ts) | `UserService` Model. 가입·로그인·내 정보 Slot. |
| [user-store.ts](./user-store.ts) | 메모리 저장소. 실제 서버라면 DB가 들어갈 자리입니다. |
| [security.ts](./security.ts) | PBKDF2-SHA-256(Web Crypto) 비밀번호 hash와 token 생성. |
| [http.ts](./http.ts) | HTTP 요청을 Signal 호출로 바꾸는 handler. |
| [server.ts](./server.ts) | `startServer`: 서버 시작과 순서대로 종료. |
| [application.test.ts](./application.test.ts) | HTTP 없이 Signal로 가입·로그인·조회, 중복, 잘못된 입력, 인증을 확인합니다. 요청마다 응답이 하나인지도 확인합니다. |
| [server.test.ts](./server.test.ts) | 실제 HTTP로 흐름과 상태 코드, Slot 오류의 500, 시간 초과의 503, 첫 응답 우선, 진행 중 요청을 마친 뒤 종료를 확인합니다. |

## 주의

- 오류 격리는 Signal을 부르는 쪽(HTTP adapter)에서 합니다.
- 비동기 작업(PBKDF2-SHA-256 hash)이 끝나기 전에 시간 초과로 응답했다면, 작업은 계속 진행되고 늦은 응답은 버려집니다. 이미 시작한 저장은 되돌리지 않습니다.
- 예제입니다. session 만료, 로그아웃, 요청 수 제한, TLS 등은 다루지 않습니다.

## 사용

```ts
const server = await startServer({ port: 3000 })
// server.url로 요청
await server.stop() // 진행 중인 요청을 마친 뒤 Model과 저장소를 해제합니다
```
