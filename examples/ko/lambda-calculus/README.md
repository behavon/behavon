# 람다 대수

타입 없는 람다 항을 줄입니다. 함수에 인자를 넣는 일(베타 축약)과, 본문에서 매개변수를 인자로 바꾸는 일(치환)을 모두 규칙으로 적었습니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 보여 주는 기능

- 치환 같은 보조 계산도 규칙으로 적기: `subst(본문, 이름, 값)`을 한 노드씩 밀어 내림
- `crl` 조건으로 두 값이 같은지에 따라 규칙 고르기
- 끝나지 않는 항이 있으므로 `rewrite`에 횟수 제한을 두고 `"limit"`와 `"stuck"`을 구분
- 규칙의 `v("N")`과 항 안의 `ref("x")` 구분: 앞은 규칙의 자리, 뒤는 데이터

## 규칙 읽기

```ts
rl("beta", app(term("lam", v("N"), v("B")), v("A")), subst(v("B"), v("N"), v("A")))
```

함수 `\N.B`에 인자 `A`를 넣으면 "본문 `B`에서 `N`을 `A`로 바꾼 것"이 됩니다. 나머지 다섯 규칙이 그 바꾸기를 수행합니다.

이 예제의 치환은 같은 이름의 안쪽 매개변수는 지키지만, 인자 안의 자유 변수가 안쪽 매개변수에 잡히는 경우(이름 바꾸기가 필요한 경우)는 다루지 않습니다.

## 구성

| 파일 | 역할 |
| --- | --- |
| [lambda.ts](./lambda.ts) | `Lambda` Model과 `LambdaPort`. input은 줄일 항입니다. 항을 만드는 `lam`·`app`·`ref`도 내보냅니다. |
| [lambda-view.tsx](./lambda-view.tsx) | `LambdaView` React 컴포넌트. |
| [lambda.test.ts](./lambda.test.ts) | 축약, 같은 이름의 안쪽 매개변수, 끝나지 않는 항을 확인합니다. |
| [lambda-view.test.tsx](./lambda-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const identity = lam("x", ref("x"))
const constant = lam("x", lam("y", ref("x")))
const lambda = Behavon.createModel(Lambda, app(app(constant, identity), ref("z")))
lambda.reduce(50)
// view의 term: "\\x.x", status: "stuck"
lambda.dispose()
```
