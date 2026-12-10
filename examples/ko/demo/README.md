# 데모 앱

위 사례를 한 React 앱에서 골라 봅니다.

## 실행

```sh
# 저장소 루트에서 behavon을 먼저 빌드합니다
npm run build

cd examples
npm install
npm run demo:ko
```

주소창의 `#counter`처럼 사례 id로 바로 열 수 있습니다.

## 보여 주는 기능

- React root 하나에서 사례 전환. '처음부터 다시'를 누르면 같은 사례의 Model과 화면을 새로 만듭니다.
- 사례마다 화면 위에 설명(무엇인지, 해 볼 것, 왜 그렇게 되는지)을 표시
- 화면을 먼저 내린 뒤 Model을 정리하는 순서: 다음 사례의 Model을 만들고 `flushSync`로 화면을 바꾼 뒤, 이전 화면이 내려간 것을 확인하고 이전 Model을 `dispose()`
- 바깥 서비스는 브라우저용 가짜(`browser-services.ts`)로 연결. 일정 시간 뒤 응답하고, 취소 신호(`AbortSignal`)가 켜지면 바로 멈춥니다.

## 사례

사례를 고르면 화면 위에 그 사례가 무엇인지, 해 볼 것, 왜 그렇게 되는지(소스 한 줄과 설명)가 나옵니다. 해 볼 것은 거기 적힌 순서대로 따라 하면 됩니다. '처음부터 다시'를 누르면 지금 사례를 처음 상태로 다시 엽니다.

- 카운터
- 할 일 목록
- 팀 보드
- 검색
- 업로드 대기열
- DB 세션
- 견적 요청
- 계좌 이체
- 도서관 대출·반납·예약 대기
- 거래소 시뮬레이션
- 신호등
- 개찰구
- 자판기
- 엘리베이터
- 미디어 플레이어
- 반사적 주문
- 참·거짓 식 줄이기
- 페아노 산술
- 람다 대수
- 사실에서 결론 끌어내기
- 재료를 쓰는 부엌
- 격자 합계 모으기
- 격자 변화 알리기

[chat](../chat/)은 실제 WebSocket 서버가 필요하고, [api-server](../api-server/)는 Node 서버라서 넣지 않았습니다.

## 구성

| 파일 | 역할 |
| --- | --- |
| [cases.tsx](./cases.tsx) | 사례 목록. 사례마다 설명(`guide`)과 Model·화면을 만들고 정리하는 방법. |
| [demo-guide.tsx](./demo-guide.tsx) | `DemoGuideView`: 사례의 설명을 그리는 React 컴포넌트. |
| [demo-host.tsx](./demo-host.tsx) | `createDemoHost`: React root 하나에서 설명과 화면을 그리고, 사례를 바꾸고 정리하는 순서. |
| [browser-services.ts](./browser-services.ts) | 검색·업로드·DB·견적의 브라우저용 가짜 서비스. |
| [main.tsx](./main.tsx), [index.html](./index.html) | 사례 선택 상자, '처음부터 다시' 버튼, 주소의 `#id` 연결. |
| [vite.config.ts](./vite.config.ts) | `npm run demo:ko`의 설정. |
| [demo-host.test.tsx](./demo-host.test.tsx) | 화면이 내려간 뒤 Model 정리, 같은 사례 다시 시작, 없는 id, 모든 사례를 오류 없이 열고 닫기, 설명이 화면 위에 나오는지, 설명이 인용한 코드가 그 사례의 소스에 있는지, 두 언어의 설명이 같은 구성인지를 확인합니다. |
| [guide-steps.test.tsx](./guide-steps.test.tsx) | 설명의 "해 볼 것"을 데모 사례에서 적힌 순서대로 따라 해 봅니다. 카운터부터 거래소 시뮬레이션까지 10개는 전부, 머신 사례는 각 사례의 화면 테스트가 다루지 않는 항목(엘리베이터의 중복 호출, 페아노와 참·거짓 식의 데모 입력, 부엌의 마지막 항목)을 따라 합니다. |
| [main.test.tsx](./main.test.tsx) | `index.html`과 `main.tsx`를 jsdom에 불러 사례 목록, 주소의 `#id`, '처음부터 다시', 접혀 있는 "왜 그렇게 되는가"를 확인합니다. CSS로 정해지는 겉모습은 확인하지 않습니다. |
| [browser-services.test.ts](./browser-services.test.ts) | 가짜 서비스의 응답과 취소를 확인합니다. |
