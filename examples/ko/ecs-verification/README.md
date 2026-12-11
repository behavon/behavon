# 대전략 게임 규모 ECS 검증 부하

대전략 게임의 모델 계산과 같은 형태의 검증 부하입니다. 부하의 구성, R1의 구조, 정답 검사와 측정 실행 방법은 공용 폴더의 [ECS 검증 부하 README](../../ecs-verification/README.ko.md)에 있습니다. 이 폴더에는 데모 앱에서 R0와 R1을 대조하는 화면만 있습니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `ecs-verification` · **분류**: Showcase · 테마별 응용 · **주제**: 설계와 성능 비교
- **언제 보는가**: 프로빈스·국가·사단·장비 재고가 생기고 사라지는 대전략 게임 형태의 모델을 Behavon 위에 올려 기준 구현과 매 Tick 대조하고 규모별로 잴 때
- **테마 키워드**: `#게임·시뮬레이션` `#대규모 배열·고속 계산` `#디버깅·검증·린트`
<!-- catalog-meta:end -->

1. **목적** — 기준 구현 R0와 Behavon 구현 R1을 작은 월드로 함께 돌려 매 Tick 발행 상태를 대조합니다.
2. **사용 기능** — `useArrayState`, `useLabelState`, `transaction`, `useState`, `useMutable`, `useEffect`, `useSnapshot`, `createPort`, `createModel`
3. **선행 지식** — [기초: 배열 경로 갱신과 dirty 추적 (useArrayState)](../basic-array-state/), [기초: 원자적 상태 확정과 롤백 (transaction)](../basic-transaction/), [ECS 물리·군집 시뮬레이션 실험실](../ecs/)
4. **실행과 관찰** — 저장소 방식을 고르고 '대조 실행'을 눌러 판정과 발행된 프레임 수를 확인합니다.
5. **직접 해보기** — 과제: 저장소 방식을 array·label·row로 바꿔 같은 일수를 대조하고 세 방식 모두 마지막 상태 요약값이 같은지 확인해 보세요.
6. **관련 예제** — [ECS 물리·군집 시뮬레이션 실험실](../ecs/), [Behavon · Zustand · RTK 실행 경계 벤치마크](../benchmark/)

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '대전략 게임 규모 ECS 검증 부하' 사례를 열고 다음을 해 봅니다.

1. 저장소 방식 array, 일수 3 그대로 '대조 실행'을 누릅니다. 비교한 Tick 72, 판정 '일치', 발행된 프레임 72가 나옵니다.
2. 저장소 방식을 label로, 다음에 row로 바꿔 다시 실행합니다. 판정은 '일치'이고 마지막 상태 요약값은 array와 같습니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 내용 |
| --- | --- |
| [compare.ts](./compare.ts) | `compareR0R1`: [r1.test.ts](../../ecs-verification/r1.test.ts)와 같은 방식으로 R0와 R1을 같은 Tick 수만큼 진행하며 매 Tick 요약값을 비교하고, 하루마다 정답 조건을 검사합니다. |
| [compare-view.tsx](./compare-view.tsx) | 대조 화면. 저장소 방식과 일수를 고르고 `compareR0R1`을 실행한 결과를 그대로 표시합니다. |
| `compare.test.ts`, `compare-view.test.tsx` | 대조 결과와 화면을 검사합니다. |

화면의 결과는 브라우저에서 방금 실행한 대조에서 나옵니다. 걸린 시간은 참고값이며 성능 측정이 아닙니다. 측정은 공용 README의 측정 실행 절차를 따릅니다.
