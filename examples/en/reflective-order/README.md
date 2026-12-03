# Reflective order

The steps of an order are rewrite rules, and a policy adds or removes those rules while the order is running.

## What it shows

- Keeping a machine with a term and rules inside a Model with [`createMachine` and `useMachine`](../../../docs/en/api/useMachine.md)
- Consuming only the status with a `bag` pattern and leaving the rest (`item(...)`) as it is
- Returning the machine reference (`[get, controller]`) as the Model's output and receiving it as `modules` of another machine
- Changing the rules of another running machine with `metaAddRule` and `metaDelRule` placed in a rule's result term
- Reading the target machine's latest rules in a `crl` condition so the same rule is installed only once
- Showing which rule consumed what with `trace`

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
