# 전방향 추론(Forward Chaining) 엔진

"누가 누구의 부모다"라는 사실에서 모든 조상 관계를 끌어냅니다. 새로 나올 것이 없을 때까지 규칙 두 개를 되풀이해 적용합니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `forward-chaining` · **분류**: Showcase · 테마별 응용 · **주제**: 식 계산과 추론
- **언제 보는가**: 주어진 부모 사실 묶음에서 중복 사실을 만들지 않고 더 이상 새 결론이 안 나올 때(고정점)까지 관계를 추론할 때
- **테마 키워드**: `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — '누가 누구의 부모다'라는 사실에서 모든 조상 관계를 끌어냅니다.
2. **사용 기능** — `createMachine`, `useMachine`, `bag`, `term`, `v`, `crl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [엘리베이터 층 선택 전략](../elevator/)
4. **실행과 관찰** — 추론을 누릅니다. 끌어낸 사실에 조상 관계 여섯 개가 생깁니다. 한 번 더 누릅니다. 달라지지 않습니다. 부모에 joe, 자식에 kim을 넣고 '사실 추가'를 누른 뒤 추론을 누릅니다. kim의 조상 넷이 더해집니다. 이미 있는 사실은 다시 추가할 수 없습니다.
5. **직접 해보기** — 과제: 같은 부모를 공유하는 형제(`sibling(X, Y)`) 추론 규칙을 중복 방지 조건(`crl`)과 함께 추가해 고정점까지 추론해 보세요.
6. **관련 예제** — [선형논리 자원 소비 레시피 추론](../linear-logic-kitchen/), [유한 도메인 제약 전파 이야기 설계기](../constraint-story-designer/), [선형논리(Lolli) 목표 지향 증명 탐색기](../lolli-interpreter/)

## 보여 주는 기능

- 사실을 `bag`에 두고, 규칙이 사실에서 새 사실을 만들기
- 규칙이 쓴 사실을 결과에 다시 적어 사실이 사라지지 않게 하기
- `term` 안의 `bag`은 전체와 맞으므로 `v("Rest")`가 나머지 사실을 모두 받음
- 조건에서 `Rest`를 살펴 이미 있는 사실은 다시 만들지 않기(없으면 끝나지 않음)
- 나중에 사실을 더하고 다시 추론하기

## 규칙 읽기

```ts
crl(
  "ancestor-step",
  term("kb", bag(ancestor(v("X"), v("Y")), parent(v("Y"), v("Z")), v("Rest"))),
  term("kb", bag(ancestor(v("X"), v("Y")), parent(v("Y"), v("Z")), ancestor(v("X"), v("Z")), v("Rest"))),
  (b) => !hasAncestor(b.get("Rest"), b.get("X"), b.get("Z")),
)
```

X가 Y의 조상이고 Y가 Z의 부모이면 X는 Z의 조상입니다. 가운데의 `v("Y")`가 두 사실에 같이 적혀 있어서 이어지는 사실끼리만 맞습니다. 조건은 `ancestor(X, Z)`가 아직 없을 때만 `true`입니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '전방향 추론(Forward Chaining) 엔진' 사례를 열고 다음을 해 봅니다.

1. 추론을 누릅니다. 끌어낸 사실에 조상 관계 여섯 개가 생깁니다.
2. 한 번 더 누릅니다. 달라지지 않습니다.
3. 부모에 joe, 자식에 kim을 넣고 '사실 추가'를 누른 뒤 추론을 누릅니다. kim의 조상 넷이 더해집니다.
4. 이미 있는 사실은 다시 추가할 수 없습니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [family.ts](./family.ts) | `Family` Model과 `FamilyPort`. input은 `[부모, 자식]` 쌍의 목록입니다. |
| [family-view.tsx](./family-view.tsx) | `FamilyView` React 컴포넌트. |
| [family.test.ts](./family.test.ts) | 조상 관계를 모두 끌어내는지, 다시 추론해도 그대로인지, 사실을 더한 뒤를 확인합니다. |
| [family-view.test.tsx](./family-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const family = Behavon.createModel(Family, [["tom", "bob"], ["bob", "ann"]])
family.infer()
// view의 facts에 "ancestor(tom, ann)"이 더해집니다
family.dispose()
```
