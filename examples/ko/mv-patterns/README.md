# MVP · MVVM · MVA 뷰 아키텍처 대조

하나의 도메인 Model(`Thermostat`)을 한 줄도 고치지 않고, MVP·MVVM·MVA 세 가지 연결 방식을 동시에 붙여 비교합니다.

## 문제와 설계 선택

화면 연결 방식을 비교하면서 도메인 동작까지 바꾸면 차이의 원인을 구분하기 어렵습니다. 같은 Thermostat 인스턴스에 MVP·MVVM·MVA를 붙여 연결 구조만 비교합니다. 하나의 Thermostat을 재사용하므로 세 패널은 같은 온도와 모드를 보여 줍니다. MVP는 명령형 Passive View, MVVM은 Snapshot을 노출하는 ViewModel, MVA는 양방향 Adapter로 연결합니다. 19→20→21°C 조작으로 공유 상태와 연결 차이를 관찰합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `mv-patterns` · **분류**: Showcase · 테마별 응용 · **주제**: 설계와 성능 비교
- **언제 보는가**: 온도·모드의 도메인 동작을 고정하고 같은 Thermostat 인스턴스에 MVP·MVVM·MVA를 붙여 화면 연결 차이를 비교할 때
- **테마 키워드**: `#아키텍처·합성·벤치마크` `#React 화면 연결` `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적** — 하나의 도메인 Model(Thermostat)에 MVP(Passive View), MVVM(ViewModel), MVA(Adapter)를 동시에 붙여 비교합니다.
2. **사용 기능** — `useModel`, `usePort`, `useConnect`, `subscribe`, `getSnapshot`
3. **선행 지식** — [기초: Port 공개와 부분 Snapshot (createPort · useSnapshot)](../basic-port-snapshot/), [기초: 하위 Model 관찰과 입력 전달 (useModel)](../basic-model-hierarchy/)
4. **실행과 관찰** — MVP 패널에서 '절전 (19°C)'을 누릅니다. 세 패널이 모두 19°C 냉방 상태로 함께 바뀝니다. MVVM 패널에서 '+1°C'를 누릅니다. 세 패널이 모두 20°C 유지(대기) 상태로 바뀝니다. MVA 패널에서 '+1°C'를 누릅니다. Adapter가 중재해 세 패널이 모두 21°C 난방 상태로 바뀝니다.
5. **직접 해보기** — 과제: 화씨(°F) 단위로 표시하고 입력받는 두 번째 MVVM ViewModel을 같은 `Thermostat` 인스턴스에 추가로 연결해 네 패널이 동시에 동기화되는지 확인해 보세요.
6. **관련 예제** — [카운터](../counter/), [할 일 목록](../todo-list/), [주체 지향(SOP) 문서 편집기 합성](../subject-oriented-editor/)

## 보여 주는 기능

- 표현 문자열이나 View 지식이 없는 순수 도메인 Model(`Thermostat`)을 세 아키텍처가 함께 공유
- **MVP (Passive View)**: `ThermostatPresenter`가 [`useConnect`](../../../docs/ko/api/useConnect.md)로 도메인 변경을 받아 [`useEffect`](../../../docs/ko/api/useEffect.md)에서 수동 View 인터페이스(`view.render`)를 명령형으로 구동
- **MVVM (ViewModel)**: `ThermostatViewModel`이 [`useModel`](../../../docs/ko/api/useModel.md)로 도메인 결과를 관찰하고 바인딩용 값을 [`useSnapshot`](../../../docs/ko/api/useSnapshot.md)으로 발행
- **MVA (Adapter)**: 서로를 전혀 모르는 `Thermostat`과 `MvaViewChannel` 사이를 `ThermostatAdapter`가 [`usePort`](../../../docs/ko/api/usePort.md)와 `useConnect`로 양방향 중재

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 'MVP · MVVM · MVA 뷰 아키텍처 대조' 사례를 열고 다음을 해 봅니다.

1. MVP 패널에서 '절전 (19°C)'을 누릅니다. 세 패널이 모두 19°C 냉방 상태로 함께 바뀝니다.
2. MVVM 패널에서 '+1°C'를 누릅니다. 세 패널이 모두 20°C 유지(대기) 상태로 바뀝니다.
3. MVA 패널에서 '+1°C'를 누릅니다. Adapter가 중재해 세 패널이 모두 21°C 난방 상태로 바뀝니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [thermostat.ts](./thermostat.ts) | `Thermostat`. 목표·현재 온도와 동작 모드만 계산하는 순수 도메인 Model. |
| [mvp.ts](./mvp.ts) | `ThermostatPresenter`와 수동 View 계약 `ThermostatPassiveView`. |
| [mvvm.ts](./mvvm.ts) | `ThermostatViewModel`. `useModel`로 도메인을 관찰하고 바인딩용 Snapshot을 발행합니다. |
| [mva.ts](./mva.ts) | `MvaViewChannel`과 `ThermostatAdapter`. 도메인과 View 채널이 서로를 알지 못합니다. |
| [mv-patterns.ts](./mv-patterns.ts) | 조립 함수 `createMvPatterns`. `Thermostat` 하나에 세 패턴을 모두 붙이고 역순으로 정리합니다. |
| [mv-patterns-view.tsx](./mv-patterns-view.tsx) | 세 패널을 나란히 보여 주는 React 컴포넌트. |
| [mv-patterns.test.ts](./mv-patterns.test.ts) | React 없이 세 패턴의 동기화, 경계값, 정리를 확인합니다. |
| [mv-patterns-view.test.tsx](./mv-patterns-view.test.tsx) | 화면에서 어느 패널을 눌러도 세 패널이 함께 갱신되는지 확인합니다. |

```text
                       ┌──changed (useConnect)──▶ ThermostatPresenter (MVP) ──render()──▶ Passive View
Thermostat (공유 도메인) ├──결과 (useModel)────────▶ ThermostatViewModel (MVVM) ─Snapshot─▶ React 바인딩
                       └──changed / step ◀──────▶ ThermostatAdapter (MVA) ◀──useConnect─▶ MvaViewChannel
```

## 사용

```tsx
const mv = createMvPatterns({ initialTarget: 22, initialAmbient: 20 })
root.render(
  <MvPatternsView
    presenter={mv.presenter}
    passiveViewHost={mv.passiveViewHost}
    viewModel={mv.viewModel}
    mvaView={mv.mvaView}
  />,
)
// 화면을 내린 뒤
mv.dispose()
```
