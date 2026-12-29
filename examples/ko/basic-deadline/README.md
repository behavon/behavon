# 기초: 만료 기한과 교체 (Deadline)

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-deadline` · **분류**: Basic · 기능별 기초 · **주제**: 모델 조립과 배열
- **언제 보는가**: 결제·인증 제한 시간처럼 만료 시점을 예약하고 재요청 시 이전 기한을 안전하게 교체할 때
- **테마 키워드**: `#시간·주기·기한` `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적** — 결제 기한과 승인
2. **사용 기능** — [Deadline](../../../docs/ko/api/time.md), [useListen](../../../docs/ko/api/useListen.md), `usePort`
3. **선행 지식** — [기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules)](../basic-connect/)
4. **실행과 관찰** — 결제 요청 후 3초 안에 승인하면 만료가 취소됩니다.
5. **직접 해보기** — 재요청해 기한을 교체하고 만료까지 기다리세요.
6. **관련 예제** — [기초: 부수효과와 정리 순서 (useEffect)](../basic-effect/)

[demo.tsx](demo.tsx) · [demo.test.tsx](demo.test.tsx)

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 만료 기한과 교체 (Deadline)' 사례를 열고 다음을 해 봅니다.

1. 결제 요청 뒤 3초 안에 승인을 누르면 승인 완료가 되고 원래 기한이 지나도 유지됩니다.
2. 결제 요청 뒤 2초 기다렸다 다시 결제 요청을 누릅니다. 1초 뒤에도 승인 요청이고, 두 번째 요청부터 3초가 지나면 기한 만료입니다. 두 번째 요청이 첫 기한을 교체합니다.
<!-- demo-guide:end -->
