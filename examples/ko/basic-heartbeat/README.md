# 기초: 공유 주기 타이머 (Heartbeat)

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-heartbeat` · **분류**: Basic · 기능별 기초 · **주제**: 모델 조립과 배열
- **언제 보는가**: 여러 Model이 각자 setInterval을 만들지 않고 하나의 주기 박동을 함께 구독해 시작·정지할 때
- **테마 키워드**: `#시간·주기·기한` `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적** — 하나의 주기 공유
2. **사용 기능** — [Heartbeat](../../../docs/ko/api/time.md), [useListen](../../../docs/ko/api/useListen.md), `usePort`
3. **선행 지식** — [기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules)](../basic-connect/)
4. **실행과 관찰** — 시작하면 두 수신자가 같은 순번을 받고 정지하면 둘 다 멈춥니다.
5. **직접 해보기** — 정지 후 다시 시작해 순번을 확인하세요.
6. **관련 예제** — [기초: 부수효과와 정리 순서 (useEffect)](../basic-effect/)

[demo.tsx](demo.tsx) · [demo.test.tsx](demo.test.tsx)

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 공유 주기 타이머 (Heartbeat)' 사례를 열고 다음을 해 봅니다.

1. 시작을 누르고 1초 기다리면 1 / 1입니다. 다음 틱 전에 정지를 누르면 4초가 지나도 1 / 1 그대로입니다.
2. 다시 시작하면 1초 뒤 1 / 1, 2초 뒤 2 / 2입니다. 순번을 1부터 새로 시작합니다.
<!-- demo-guide:end -->
