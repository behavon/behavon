# Policy-driven live order rule hot-swapping

The steps of an order are rewrite rules, and a policy adds or removes those rules while the order is running.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `reflective-order` · **Tier**: Showcase · Domain theme · **Topic**: Rule rewriting and constraint solving
- **When to read**: When a policy machine dynamically adds and removes refund or shipping rules on a live order machine
- **Keywords**: `#State machines & workflows` `#Logic, constraints & PL`
<!-- catalog-meta:end -->

1. **Purpose** — The steps of an order (pay, ship, refund) are rules, and a policy adds or removes the rules of the running order. In 'Machine state', {...} is a bag and item(book, 1) is one book.
2. **APIs used** — `createMachine`, `useMachine`, `useModel`, `metaAddRule`, `metaDelRule`, `q`, `bag`, `rl`, `crl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Basic: Runtime rule reflection & hot-swapping (meta*)](../basic-machine-meta/)
4. **Run and observe** — Click Pay. The status becomes Paid. Click Refund (no rule). Nothing happens, because the rules now do not include refund. Click Allow refund. refund appears in the rules now. If it is already allowed, nothing happens. Click Refund. Now it works. Click Start over, then Pay, then Hold shipping. ship is gone from the rules and Ship does nothing.
5. **Try changing** — Challenge: Add an `allow-return` policy rule to `PolicyMachine` that installs a return transition for shipped orders at runtime.
6. **Related examples** — [Basic: Runtime rule reflection & hot-swapping (meta*)](../basic-machine-meta/), [Live-compiled order approval workflow](../reflective-workflow/), [Meta-rule safety checker & inverse compiler](../rule-compiler/)

## What it shows

- Keeping a machine with a term and rules inside a Model with [`createMachine` and `useMachine`](../../../docs/en/api/useMachine.md)
- Consuming only the status with a `bag` pattern and leaving the rest (`item(...)`) as it is
- Returning the machine reference (`[get, controller]`) as the Model's output and receiving it as `modules` of another machine
- Changing the rules of another running machine with `metaAddRule` and `metaDelRule` placed in a rule's result term
- Reading the target machine's latest rules in a `crl` condition so the same rule is installed only once
- Showing which rule consumed what with `trace`

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Policy-driven live order rule hot-swapping' in the demo app (`npm run demo:en`) and try the following.

1. Click Pay. The status becomes Paid.
2. Click Refund (no rule). Nothing happens, because the rules now do not include refund.
3. Click Allow refund. refund appears in the rules now. If it is already allowed, nothing happens.
4. Click Refund. Now it works.
5. Click Start over, then Pay, then Hold shipping. ship is gone from the rules and Ship does nothing.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [order.ts](./order.ts) | The `Order` Model and `OrderPort`. The input is the item and quantity, and the output is the machine reference. |
| [policy.ts](./policy.ts) | The `Policy` Model and `PolicyPort`. The input is the order instance. |
| [format.ts](./format.ts) | Turns a term into text for the screen. |
| [order-view.tsx](./order-view.tsx) | The `OrderPanel` React component. It takes the `TypedModelRef` of both Models. |
| [order.test.ts](./order.test.ts) | Checks adding and removing rules and the order's progress without a screen. |
| [order-view.test.tsx](./order-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const order = Behavon.createModel(Order, { itemId: "book", quantity: 1 })
const policy = Behavon.createModel(Policy, order)
root.render(<OrderPanel order={order} policy={policy} />)
// after unmounting the screen
policy.dispose()
order.dispose()
```

At first there is no `refund` rule, so the Refund button does not change the order. Allow refund makes the policy install the `refund` rule in the order machine, and after that a paid order can be refunded.
