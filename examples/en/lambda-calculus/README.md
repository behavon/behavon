# Lambda calculus

Reduces untyped lambda terms. Both passing an argument to a function (beta reduction) and replacing the parameter in the body with the argument (substitution) are written as rules. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## What it shows

- Writing a helper calculation such as substitution as rules too: `subst(body, name, value)` is pushed down one node at a time
- Choosing a rule by whether two values are equal, with `crl` conditions
- Some terms never finish, so `rewrite` has a step limit and `"limit"` is told apart from `"stuck"`
- Telling `v("N")` in a rule from `ref("x")` in a term: the first is a place in a rule, the second is data

## Reading the rules

```ts
rl("beta", app(term("lam", v("N"), v("B")), v("A")), subst(v("B"), v("N"), v("A")))
```

Passing the argument `A` to the function `\N.B` gives "the body `B` with `N` replaced by `A`". The other five rules carry out that replacement.

The substitution in this example respects an inner parameter with the same name, but it does not handle a free variable of the argument being captured by an inner parameter (the case that needs renaming).

## Files

| File | Role |
| --- | --- |
| [lambda.ts](./lambda.ts) | The `Lambda` Model and `LambdaPort`. The input is the term. It also exports `lam`, `app`, and `ref` for building terms. |
| [lambda-view.tsx](./lambda-view.tsx) | The `LambdaView` React component. |
| [lambda.test.ts](./lambda.test.ts) | Checks reduction, an inner parameter with the same name, and a term that never finishes. |
| [lambda-view.test.tsx](./lambda-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const identity = lam("x", ref("x"))
const constant = lam("x", lam("y", ref("x")))
const lambda = Behavon.createModel(Lambda, app(app(constant, identity), ref("z")))
lambda.reduce(50)
// term of view: "\\x.x", status: "stuck"
lambda.dispose()
```
