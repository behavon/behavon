# Why useModel Is Not an Ownership Relation

English | [한국어](./why-usemodel-is-not-ownership.ko.md)

*The first idea was Composition: a parent creates its child and holds the child's lifetime. This is about why that idea did not hold, and what the current form protects.*

Behavon's manual says two things about `useModel`.

- It does not own the target. The target stays alive after observation stops.
- When the target is terminated, this Model is terminated too.

The two sentences look inconsistent. What makes the termination of a target it does not own the termination of this Model? This essay answers that question. The answer is not a designer's preference but a fact: I went down another road, and that road collided with Behavon's core principle.

## 1. The first idea: the parent creates the child and ends it

The first idea of `useModel` was Composition in the object-oriented sense. A parent Model `A` creates a child Model `B` inside its body, `B` belongs to no one but `A`, and when `A` ends, `B` ends.

This is the code I wanted. **The code below is not a real API.**

```ts
// Not a real Behavon API. Imaginary code to show the first idea.
function Car(): string {
  const [rpm] = useChildModel(Engine, 0) // Car creates and owns Engine
  return `rpm ${rpm}`
}

const car = createModel(Car, undefined)
car.dispose() // Engine ends
```

Had this held, there were two advantages. The assembly code has no call to the child's `dispose()`, and reverse-order termination, the outside ending the child, has no way to occur.

## 2. Where it got stuck: the moment the child meets the outside

Using the child inside the parent and nowhere else works. Reading the child's result, calling the child's Signals, and wiring the parent's and child's Signals and Slots are possible in the types and in the runtime.

What gets stuck is the next step: when child `B` has to be connected to the outside. "The outside" is either the view component `b` that corresponds to `B`, or another Model that has to communicate with `B`.

### The principle to protect

In Behavon a Model expresses a concern. If the screen has a parent view `a` and a child view `b`, the correspondence has to be the following.

```text
Model 관계:  A ─── B        뷰 관계:  a ─── b
대응:        A ↔ a   뷰 a는 Model A의 관심사만 안다
             B ↔ b   뷰 b는 Model B의 관심사만 안다
```

(Model relation `A ─── B`, view relation `a ─── b`; `A ↔ a` means view `a` knows Model `A`'s concern and nothing else, and `B ↔ b` means view `b` knows Model `B`'s concern and nothing else.)

`examples/ko/bank-transfer/bank-view.tsx` in the repository shows this correspondence. `BankView` receives one `bank` ref, and `AccountRow`, which draws one account line, receives each `account` ref. `BankView` knows nothing about an account's internals.

### The three conditions are incompatible

If `B` is created inside `A`, the outer assembly layer has an instance of `A` and no instance of `B`. In that state the following three conditions are incompatible.

1. **Internal creation**: `B` is created inside `A`'s body, so the outside holds no reference to `B`.
2. **Independent wiring**: the child view `b` and other Models must reach `B`'s interface without going through `A`.
3. **Purity of the public contract**: `A`'s Port and view `a` must know nothing about `B`'s existence or type.

Choose 1 and `A` becomes the only path to `B`. The one way to solve 2 is through `A`'s boundary, and that way breaks 3.

### Two things I tried

**The parent Port re-exports the child's Signals and Slots.** `A`'s Port exposes `B`'s Signals and Slots under `A`'s name. In this approach `A`'s Port is not `A`'s concern but `AB`, a flattening of `A` and `B`. The big problem is that there is no independent ref of `B` to hand to the child view `b`. The `B ↔ b` correspondence itself disappears.

**The parent Port carries the child ref as an entry.** Add "child Model ref" to the kinds of entries a Port can expose, take it out as `refA.b`, and pass it as `<b model={refA.b} />`. Since `b` receives `B`'s ref, `B ↔ b` appears preserved, but `B`'s Port is inside `A`'s public contract, so `A`'s interface becomes `AB`. With grandchildren the chain continues to the levels below. View `a` stops being a component for `A`'s concern and becomes a component that knows `B`'s existence and type and ferries it to the child view. That is an `AB ↔ a` coupling.

The two approaches go against "separation of concerns" and "containing the spread of dependencies." Those are the very reasons Behavon exists, so I could not give them up.

## 3. Creation and disposal moved outside

If `A`'s Port is to carry `A`'s concern and `B`'s Port `B`'s concern and nothing else, there is one way. Create `A` and `B` with `createModel` in the outer assembly layer, pass `B`'s instance to `A` as input, and in the views pass `A` to `a` and `B` to `b`.

```ts
function Engine(rpm: number): number {
  return rpm
}

function Car(engine: ModelInstance<number, number>): string {
  const [rpm] = Behavon.useModel(engine)
  return `rpm ${rpm}`
}

// The assembly layer creates both and holds both lifetimes
const engine = Behavon.createModel(Engine, 0)
const car = Behavon.createModel(Car, engine)

car.dispose()
engine.dispose()
```

With creation and lifetime outside, `useModel` stopped being an ownership relation. When `A` ends, `B` does not. In object-oriented terms, it moved from Composition to Aggregation.

This choice opened two relations that Composition could not express. The two relations are in the repository's examples.

- **A target that outlives the one referring to it.** In `examples/ko/reflective-order`, `Policy` reads a running `Order` with `useModel` and ends with `policy.dispose()`, and `order` keeps working through the refund after `policy` has ended.
- **One target used by several Models.** In `examples/ko/team-board/board.ts`, one `tasks` created outside is read by `Summary` with `useModel`, and `Members` and `Board` connect to it with `usePort`.

## 4. The child's termination terminates the parent

One question remains. `A` does not own `B`, so what state should `A` be in when `B` ends while `A` is alive?

There were two options.

- **Treat termination as a value or an event.** `useModel` returns a "the target has ended" state and `A` lives.
- **End `A` with it.**

I chose the second. With the first, code appears that wants to use the ended child, and code appears that wants to make use of the ended child's last value. The two kinds of code treat something that does not exist as if it did, and the bugs that follow are hard to trace. `useModel` has to mean "reads the result of a live target," and without the target that Model does not stand.

Ending `A` must not hide the ending. The owner of lifetimes is the outer assembly code, and the normal disposal order is the referrer, then the referenced target: `car.dispose()` and then `engine.dispose()`. If that order is reversed and `engine` is ended, and `car` disappears without a report, you cannot tell whether that was an intended joint termination or a bug in the disposal order. `car` is gone without a call to `car.dispose()`, and no code shows that fact. It is a problem because it is implicit.

The current behavior is this. When the observed target is `dispose()`d, the observing Model is terminated at its next evaluation with a `disposed during model observation` error, and that error is reported. If that evaluation switched to another live target, it is not terminated.

This is the final form of `useModel`.

```text
A ─useModel→ B

A 가 끝나면:  B 는 산다        (A 는 B 를 소유하지 않는다)
B 가 끝나면:  A 도 끝난다      (B 없이 A 는 성립하지 않는다. 오류로 알린다)
```

(When `A` ends, `B` lives: `A` does not own `B`. When `B` ends, `A` ends: `A` does not stand without `B`, and an error says so.)

The direction of the lifetime dependency is the reverse of the first idea: `child → parent` instead of `parent → child`. Borrowing UML terms, it is neither Composition nor Aggregation but a strong one-way Association with a mandatory reference. One rule attaches to it. An instance has one `useModel` observer. A state in which two parents hold one child's input does not stand. When several Models need to communicate with one instance, they use `usePort` and Signals and Slots.

## 5. The price of this decision

What I accepted when I gave up the first idea, and what each buys.

| Accepted | What it buys | How to deal with it |
| --- | --- | --- |
| A Model body cannot create a child Model | The `A ↔ a`, `B ↔ b` correspondence. `A`'s Port carries `A`'s concern and nothing else | An outer assembly function creates it with `createModel` and passes it as input |
| Each instance needs its own `dispose()` call. The order is the referrer, then the referenced | The core does not depend on React. The assembly layer outside the screen holds the lifetimes | The assembly function returns a function that `dispose()`s in reverse creation order (`createTeamBoard` in `team-board`) |
| Reversing the disposal order ends the observing Model with a reported error | A wrong disposal order is reported | If the error message is `disposed during model observation`, check the disposal order |
| A Port exposes three kinds of entries: Signal, Slot, and snapshot id. It cannot carry a child Model ref | The Port does not grow into `AB` | The assembly layer hands the child Model's ref to view `b` |
| An instance has one `useModel` observer | No conflict from two parents manipulating one target's input | Many-to-one communication goes through `usePort` and Signals and Slots |

## 6. Proposed alternatives, and why I did not take them

These are the alternatives that come up when I explain this structure. I considered them and did not take them. Writing down the reasons saves repeating the same discussion.

**Leave `A`'s Port alone, and use a separate binding key and an assembly registry to get the ref of the `B` created inside `A` out to the outside.**
That moves the coupling removed from the Port into an implicit side channel: a module-global binding key. It is an inverted `Context`, a Service Locator. `A`'s signature does not tell which child bindings are registered inside, and the moment you write a child-binding contract on `A` to guarantee it in the types, `A`'s external contract is `AB`. Behavon rules out implicit injection whose dependency scope cannot be known.

**For internal splits with no outside view and no sibling connection, add a Hook for internal creation.**
That place is taken by custom Hooks. A sub-concern that needs no external Port and no independent view is expressed with Hooks inside the same Model or with a custom Hook, and it shares `A`'s lifetime without a new primitive. The moment requirements grow and that sub-concern gains a view `b` or a sibling connection, an internal-only Model demands a full rewrite into the externally created structure. A structure that forces a rewrite as a small program grows is one to avoid.

**Create outside, but separate the usage ref from the disposal right and hand the disposal right to `A`, so that `A.dispose()` cascades to `B.dispose()` without polluting the Port.**
The Port survives, but the disposal order breaks. If `A.dispose()` ends `B` while view `b`, which received `B`'s ref from outside, is on screen, the snapshot subscription `b` holds throws. In a structure like `team-board`, where `Summary` observes `tasks` with `useModel` and its siblings `Members` and `Board` use the same `tasks` through `usePort`, giving `Summary` the disposal right means `summary`'s termination fails the siblings that are alive. The one party that knows the safe disposal order for the screen and the whole graph is the outer assembly layer, not `A`.

**For children that grow and shrink, put a Coordinator outside and synchronize creation and `dispose()`.**
The domain lifetime rules of items, their creation, retention, and removal, scatter into imperative code outside the Models. For the problem of handling the identity and lifetime of item instances in one frame as data grows and shrinks, I plan a different solution, and that belongs in a separate essay.

**Add a wrapper that calls `dispose()` when the React component unmounts.**
The instance was created by assembly code outside React. The one that created it ends it. The component receives the instance and draws it, so the screen going away is no reason to end the instance. When the time comes to end it, take down the screen before the code that created it calls `dispose()`.

## 7. Summary

`useModel` started as Composition, passed through Aggregation, and became a strong one-way Association in which the child's end is the parent's end. There is one reason for the whole journey: parent Model `A` corresponds to view `a`, child Model `B` corresponds to view `b`, and `A`'s public contract must carry `A`'s concern and nothing else. The current form is what you get when you keep that principle while keeping `useModel`'s meaning, "reads the result of a live target." It differs from the first idea, but it is not unfinished.
