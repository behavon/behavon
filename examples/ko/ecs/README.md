# ECS 물리·군집 시뮬레이션 실험실

상태 전환, 킥볼, 보이드 생태계, 교통, 공장 물류, 파티클, 콘웨이의 생명 게임, 군중 시뮬레이션을 제공합니다. examples 디렉터리에서 `npm run demo:ko`를 실행한 뒤 `#ecs`를 여세요.

`plain`은 TypeScript 기준 구현입니다. `array`는 Behavon에서 변경된 행 경로를 개별 갱신하고, `batch`는 변경된 행 배열을 틱마다 한 번 교체하며, `ecs`는 엔티티(슬롯·세대)·컴포넌트(독립 TypedArray 열 `useArrayState`)·시스템(순차 실행 ID `useArrayState`와 Tick 작업 버퍼)을 조합해 매 틱 객체 행 재구성 없이 열 단위로 상태를 갱신합니다. 체크포인트는 화면을 열어 둔 동안 현재 프레임과 조작 설정을 메모리에 보관합니다. 복원할 때는 저장한 시뮬레이션과 초기 부하를 현재 선택한 전략으로 실행합니다. 최근 틱 소요 시간은 틱 실행을 요청하고 완료된 프레임을 받기까지의 시간입니다.

- [공유 시뮬레이션](../../ecs/scenes.ts)
- [월드 전략](../../ecs/world.ts)
- [E/C/S 열 조합 모델](../../ecs/ecs-world.ts)
- [실험실 화면](../../ecs/playground.tsx)
- [여덟 장면의 목표·공장 조작 지원 범위·전략 비교](../../ecs/TASKS.md)

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `ecs` · **분류**: Showcase · 테마별 응용 · **주제**: 시뮬레이션
- **언제 보는가**: 게임·물리처럼 수많은 개체의 컴포넌트 열 배열을 매 프레임 고속 갱신하며 배열 전략과 체크포인트를 비교할 때
- **테마 키워드**: `#게임·시뮬레이션` `#대규모 배열·고속 계산` `#아키텍처·합성·벤치마크`
<!-- catalog-meta:end -->

1. **목적** — 같은 월드 인터페이스와 네 가지 갱신 전략(plain·array·batch·ecs)으로 여덟 가지 시뮬레이션을 실행합니다.
2. **사용 기능** — `useArrayState`, `useState`, `useMemo`, `useEffect`, `createModel`, `useMutable`
3. **선행 지식** — [기초: 배열 경로 갱신과 dirty 추적 (useArrayState)](../basic-array-state/), [기초: TypedArray 제자리 갱신 (setAt.unsafe)](../basic-array-unsafe/), [격자 부분 합계 집계](../grid-rollup/)
4. **실행과 관찰** — 상태 전환에서 중심과 반경을 정해 영역 전환을 누르세요. 한 번 더 누르면 활성 상태가 돌아옵니다. 한 틱 실행으로 한 번 진행하거나 재생과 일시 정지로 자동 진행을 조작하세요. 체크포인트를 저장하고 갱신 전략을 바꾼 뒤 복원하세요. 저장한 틱에서 다음 틱을 실행할 수 있습니다. 킥볼이나 보이드 생태계 등 다른 시뮬레이션을 고르고 해당 조작을 사용해 보세요.
5. **직접 해보기** — 과제: 체크포인트를 저장한 뒤 plain·array·batch·ecs 네 전략으로 같은 장면을 각각 5틱 진행해 엔티티 상태가 동일하게 수렴하는지 비교해 보세요.
6. **관련 예제** — [격자 부분 합계 집계](../grid-rollup/), [다중 투자자 거래소 시뮬레이션](../market-simulation/), [Behavon · Zustand · RTK 실행 경계 벤치마크](../benchmark/), [대전략 게임 규모 ECS 검증 부하](../ecs-verification/)

## 사용

```tsx
root.render(<EcsExample />)
// 화면과 월드를 함께 해제합니다.
root.unmount()
```

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 'ECS 물리·군집 시뮬레이션 실험실' 사례를 열고 다음을 해 봅니다.

1. 상태 전환에서 중심과 반경을 정해 영역 전환을 누르세요. 한 번 더 누르면 활성 상태가 돌아옵니다.
2. 한 틱 실행으로 한 번 진행하거나 재생과 일시 정지로 자동 진행을 조작하세요.
3. 체크포인트를 저장하고 갱신 전략을 바꾼 뒤 복원하세요. 저장한 틱에서 다음 틱을 실행할 수 있습니다.
4. 장면별 목표와 결과를 확인하세요. 공장은 앞 6틱 병목, 뒤 2틱 해제로 생산물 보존과 소비 재개를 확인합니다. 저장 후 5틱 네 전략 비교에서 매 틱 상태·최초 차이·행/열 기록·평균 완료시간을 확인하세요. ECS 검증은 별도의 72틱 대조입니다.
<!-- demo-guide:end -->
