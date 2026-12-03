# 사실에서 결론 끌어내기

"누가 누구의 부모다"라는 사실에서 모든 조상 관계를 끌어냅니다. 새로 나올 것이 없을 때까지 규칙 두 개를 되풀이해 적용합니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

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
