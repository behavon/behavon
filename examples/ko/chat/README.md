# 실시간 채팅과 WebSocket 수명

WebSocket으로 채팅방에 접속해 메시지를 주고받습니다. 연결이 끊기면 이유를 보여 주고 다시 연결할 수 있습니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `chat` · **분류**: Integrated · 간단한 통합 · **주제**: 비동기 작업과 자원 수명 · **환경**: 브라우저 시뮬레이션 (Node 원본 제공)
- **언제 보는가**: WebSocket 연결 열기·닫기·예기치 않은 서버 끊김(lost) 감지와 재연결 상태를 깔끔하게 관리할 때
- **테마 키워드**: `#비동기·네트워크·자원` `#서버·백엔드·세션` `#React 화면 연결`
<!-- catalog-meta:end -->

1. **목적** — useResource로 WebSocket 연결을 열고 메시지를 주고받으며, 서버 끊김 이유를 표시하고 다시 연결합니다.
2. **사용 기능** — `createResource`, `useResource`, `useEffect`, `useState`
3. **선행 지식** — [기초: 외부 자원 열기·정상 닫기·강제 중단 (useResource)](../basic-resource/), [기초: 부수효과와 정리 순서 (useEffect)](../basic-effect/)
4. **실행과 관찰** — 열고 0.1초 기다리면 상태가 '연결됨'이 되고 안내 메시지가 도착합니다. 메시지를 입력하고 보내기를 누르면 내 이름으로 메시지가 추가됩니다. '/끊기'를 보내면 서버 연결 끊김(1006)이 재현되고, '다시 연결'을 누르면 다시 접속합니다.
5. **직접 해보기** — 데모에서 '/끊기'를 보내 서버 연결 끊김(closedBy: 'lost')을 재현한 뒤 다시 연결해 보고, 끊긴 상태에서 자동 재연결 규칙을 추가해 보세요.
6. **관련 예제** — [기초: 외부 자원 열기·정상 닫기·강제 중단 (useResource)](../basic-resource/), [DB 세션과 진행 중 쿼리 정리](../db-session/), [팀 보드](../team-board/)

## 보여 주는 기능

- [`createResource`](../../../docs/ko/api/useResource.md)로 WebSocket 정의
  - `open`: 연결이 열리면 끝나는 Promise. 연결 중에 취소되면 소켓을 닫습니다.
  - 연결된 뒤 서버가 끊으면 `terminated(reason)` → snapshot의 `closedBy`가 `"lost"`
  - `close`는 닫힘을 기다리고, `abort`는 바로 닫습니다.
  - action `send`와 `listen`. `listen`은 메시지 listener를 붙이고 해제 함수를 반환합니다.
- [`useResource`](../../../docs/ko/api/useResource.md)의 snapshot으로 연결 상태 표시
- 연결된 동안에만 [`useEffect`](../../../docs/ko/api/useEffect.md)에서 `listen`하고, 정리 함수로 해제
- Model이 종료되면 소켓을 닫음. 연결 중이어도 닫힙니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '실시간 채팅과 WebSocket 수명' 사례를 열고 다음을 해 봅니다.

1. 열고 0.1초 기다리면 상태가 '연결됨'이 되고 안내 메시지가 도착합니다.
2. 메시지를 입력하고 보내기를 누르면 내 이름으로 메시지가 추가됩니다.
3. '/끊기'를 보내면 서버 연결 끊김(1006)이 재현되고, '다시 연결'을 누르면 다시 접속합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [chat-socket.ts](./chat-socket.ts) | `ChatSocket` Resource. |
| [chat.ts](./chat.ts) | `Chat` Model. input은 접속 주소와 보낼 때 붙일 이름입니다. |
| [chat-view.tsx](./chat-view.tsx) | 연결 상태, 메시지 목록, 입력창, 나가기·다시 연결 버튼. |
| [fake-web-socket.ts](./fake-web-socket.ts) | 서버 쪽 동작(수락·메시지·끊기)을 테스트가 일으키는 WebSocket 대역. |
| [chat.test.ts](./chat.test.ts) | 연결, 수신, 전송, 나가기·다시 연결, 끊김, 연결 실패, 종료를 확인합니다. |
| [chat-view.test.tsx](./chat-view.test.tsx) | 화면에서 연결, 수신, 전송, 끊김 표시를 확인합니다. |

## 사용

```tsx
const chat = Behavon.createModel(Chat, { url: "wss://chat.example/room", name: "김" })
root.render(<ChatView chat={chat} />)
// 화면을 내린 뒤
chat.dispose()
```
