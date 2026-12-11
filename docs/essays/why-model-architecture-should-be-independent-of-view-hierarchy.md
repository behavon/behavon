# Why the Model Architecture Should Be Independent of the View Hierarchy

English | [한국어](./why-model-architecture-should-be-independent-of-view-hierarchy.ko.md)

## Why I Built Behavon

I started out as a C++ application developer. Working on systems of different sizes, I experienced a wide range of design methods and programming paradigms.

Along the way, three ideas shaped how I design software.

MVC, Qt's Signals and Slots, and React's Hooks.

MVC taught me how to separate responsibilities across a system. Qt's Signals and Slots taught me how to connect independent objects. Hooks showed me how to achieve separation of concerns and information cohesion together inside a single subject.

Since the days of React class components, I have built and used my own Model libraries.

The first library was a JavaScript inheritance hierarchy of Model, Service, and View inspired by Qt's Signals and Slots. The second reduced the boilerplate of that structure. The third introduced Hooks, though it remained difficult to use.

After that, I used Recoil and Zustand, and then implemented the design system I needed once more.

Behavon is my fourth library.

In this essay, I want to explain one architectural principle to developers using Behavon.

Do not make the structure of your Models depend on the structure of your Views.

## 1. MVC and Separation of Concerns

MVC (Model-View-Controller) is an architectural pattern proposed by Trygve Reenskaug in the late 1970s.

In his 1979 note [Models–Views–Controllers](https://doi.org/10.5281/zenodo.3676092), the Model represents knowledge, and the View is responsible for visually presenting the Model.

Reenskaug described a View as a presentation filter that highlights certain attributes of a Model and suppresses others.

The job of a View is not to receive every piece of information in a Model, but to obtain the information it needs for presentation.

Later, architectures such as MVP, MVVM, and MVA emerged. They differ in how they wire Models and Views together, but they share the principle of separating the domain from the presentation layer.

This connects directly to [Separation of Concerns](https://en.wikipedia.org/wiki/Separation_of_concerns) in software engineering.

React's declarative rendering, functional programming style, and unidirectional data flow are not at odds with this principle.

How you render, how data flows, and how you divide system responsibilities are distinct design problems.

Behavon does not force a particular flavor of MVC. It provides a foundation for composing Models and Views independently and designing the relationships between them.

## 2. The Component Tree and Model Structure

One common way to manage state in a React application is to hold state in a top-level component and pass it down to descendants through Context or Props.

In Behavon, you can also create a single Model, share it from the top-level component, and pass it down to child components.

I do not recommend this structure.

```mermaid
flowchart TD
  App[Application Model] --> Root[Root View]
  Root --> A[View A]
  Root --> B[View B]
  A --> C[View C]
  B --> D[View D]
```

In this structure, the component tree becomes both the layout of the screen and the distribution structure of the Model.

The View hierarchy represents visual containment on screen. The Model structure represents the relationships among state and behavior in the application's problem domain.

There is no reason those two structures have to match.

Suppose a single screen displays user information, an order list, product search, notifications, and network connection status.

The fact that these appear on the same screen is no reason they belong in the same Model. Nor is the fact that things appear on different screens a reason they must belong to different Models.

Models should be organized around the problems the application solves.

Views should be organized around how those problems and their results are presented to the user.

The two structures carry different responsibilities and change for different reasons.

## 3. Module Decomposition and Information Hiding

In his 1972 paper [On the Criteria To Be Used in Decomposing Systems into Modules](https://doi.org/10.1145/361598.361623), David L. Parnas explained that the benefits of modularization depend on the criteria used to decompose a system.

Splitting a program into many modules is not the goal of modularization.

The criterion Parnas proposed is to hide design decisions that are likely to change inside a module so that other modules do not depend on them.

This is the foundation of [Information Hiding](https://en.wikipedia.org/wiki/Information_hiding).

When the way product search works changes, there is no reason order management logic should have to change with it. When the network retry policy changes, there is no reason a View should need to understand that policy.

Each Model owns the state, behavior, and computation belonging to its concern. Other Models and Views use only its public interface.

Behavon's Port, Signal, Slot, and Snapshot are the means for expressing that boundary.

Instead of exposing its internal state, a Model defines the actions the outside can request and the results the outside can observe.

A View's implementation does not need to depend on a Model's internal state layout or how it computes values.

## 4. Separation of Concerns and Information Cohesion

In 1974, W. P. Stevens, G. J. Myers, and L. L. Constantine presented a method for designing modules to reduce program complexity in [Structured Design](https://doi.org/10.1147/sj.132.0115).

Two central software engineering concepts from this work are [Cohesion](https://en.wikipedia.org/wiki/Cohesion_%28computer_science%29) and [Coupling](https://en.wikipedia.org/wiki/Coupling_%28computer_programming%29).

Cohesion describes how closely the elements inside a module belong together; coupling describes the dependencies between modules.

The principle of module design is to group related responsibilities cohesively and reduce unnecessary dependencies between modules.

What has come to matter most to me in building systems is where the information needed to understand a single behavior lives.

Consider a structure where state lives in a Store, behavior lives in Actions, state transitions live in a Reducer, side effects live in Middleware, and triggering conditions live in a View.

To understand a single behavior, you may have to piece together information scattered across many places.

It is still possible to maintain concern-level cohesion in such a structure. The problem arises when splitting by technical role replaces splitting by concern.

I call the scattering of the information needed to understand a single concern across multiple locations Information Fragmentation.

Information Fragmentation raises the cost of understanding and changing code:

- You have to search across multiple modules to trace the cause of a behavior.
- You have to check triggering conditions and execution logic in different places.
- You have to trace paths of state mutation across layers.
- You have to understand the implementation of other concerns just to change one concern.

The reason I value Hooks is that they let you achieve separation of concerns and information cohesion together.

Hooks combine closures, state, dependencies, side effects, and cleanup.

Inside a single function, you can compose multiple concerns as independent units of execution while sharing the information they need.

Separating concerns does not require physically scattering the related information.

Behavon detaches these properties of Hooks from React's presentation layer and applies them to the internal design of Models.

## 5. Qt's Signals and Slots and Model Composition

Once Models are separated by concern, you need a way to compose interactions between them.

The solution I found while building C++ applications was Qt's [Signals and Slots](https://doc.qt.io/qt-6/signalsandslots.html).

[Signals and Slots](https://en.wikipedia.org/wiki/Signals_and_slots) decouple the subject that emits an event from the subjects that react to it, and allow the connections between them to be wired up separately.

An object emitting a Signal does not need to know which objects receive it. The connection can be defined from the outside.

This is where Signals and Slots differ from the [Observer pattern](https://en.wikipedia.org/wiki/Observer_pattern). In the classic Observer pattern, the observer holds a reference to the subject and registers itself directly. The subject need not know its observers, but each observer must know its subject.

With Signals and Slots, the connection can be defined outside both objects. Neither the object emitting the Signal nor the object owning the Slot needs to know the other. Whoever knows both decides what is connected to what.

For example, a Payment Model emits a Signal saying payment has completed. The Order Model updates the order status, and the Notification Model sends a notification to the user.

The Payment Model does not need to know how the Order Model or the Notification Model is implemented.

Each Model defines the behavior belonging to its own responsibility, and interactions between Models are composed by connecting Signals to Slots.

Behavon's Signal-Slot mechanism is inspired by this style of inter-object communication in Qt.

In Behavon, you compose connections between Models using Port, Signal, Slot, and `useConnect`.

When a Model needs to observe the computed result of another Model, it uses `useModel`. When it needs to use another Model's public interface without observing its output, it uses `usePort`.

Computational dependencies and behavioral forwarding are distinct relationships.

Composing interactions between Models does not require a single global Store or a central Dispatcher.

You define each Model's responsibility and connect the relationships you need.

## 6. Execution Boundaries Between Computation and Presentation

I have rarely run into rendering performance problems while using React.

When problems did happen, it was when I tried to run computations suited for `requestAnimationFrame` or an independent loop inside Hook evaluation.
I occasionally ran into bugs from mis-specified dependency arrays as well, but those were mostly isolated mistakes that were easy to fix and never became structural failures.

My guiding principle in application design has been to separate data processing from presentation.

A change in data and a change on screen are not the same event.

A simulation advances on a timer. A network connection reacts to link state and external events. Data aggregation runs when input data changes. Business logic executes in response to commands and state transitions.

Each of these computations has its own execution conditions and cadence.

There is no reason to tie them to the rendering cycle of React components.

In Behavon, a change to a Model's internal state does not automatically mean that state should be sent to React.

A Model publishes the values meant for the outside through `useSnapshot`. A View subscribes to the Snapshots it needs for presentation.

In React, you can subscribe to that external state with [`useSyncExternalStore`](https://react.dev/reference/react/useSyncExternalStore).

Model evaluation and View rendering sit on separate execution boundaries.

The goal of this structure is not to make every computation run faster. Behavon's Hook runtime has its own cost for Model evaluation, dependency comparison, and state commit.

The goal is to remove unnecessary coupling between computation and presentation.

Rendering optimization and application state architecture are separate design concerns.

## 7. The Scope of Context and Props

Props are a mechanism for composing components and passing the information needed for presentation.

Context is a mechanism for providing information shared across a subtree of components, such as themes, locale settings, or service references.

Passing a stable Model reference through Props or Context does not by itself cause unnecessary re-renders. React Context consumers react only [when the Provider's value changes](https://react.dev/reference/react/useContext).

What I advise against is using Context and Props to turn the React component tree into the application-wide propagation mechanism for state and behavior.

Creating Models at the application's entry point and supplying references to the Views that need them is a very different structure from sharing a single global Model at the root component and having every descendant depend on it.

The former composes the required relationships through [Dependency Injection](https://en.wikipedia.org/wiki/Dependency_injection).

The latter can couple the access scope and distribution structure of your Models to the View hierarchy.

Having only one Model instance is not the problem either.

The problem is concentrating unrelated responsibilities into a single Model and using it as the application-wide access boundary.

In Behavon, I recommend not using the View structure as the organizing principle for Models.

## 8. The Architecture Recommended in Behavon

In Behavon, the Model structure and the View structure are kept separate.

![Model architecture and View architecture](./images/model-view-architecture.svg)

Relationships between Models are organized around the application's state, behavior, and computation.

Relationships between Views are organized around visual presentation and containment.

Each View connects to the public interface and Snapshots of the Models it needs.

Multiple Views can subscribe to a single Model's Snapshots, and a single View can subscribe to Snapshots from multiple Models.

Rearranging Views does not require changing how Models are structured.

Changing how a Model computes internally does not require changing Views as long as its public interface stays the same.

The practical guidelines for using Behavon this way are:

- Do not concentrate all application state and behavior into a single global Model.
- Organize Models around application concerns rather than the View hierarchy.
- Separate a Model's internal state from the information it exposes.
- Express computational dependencies between Models with `useModel`.
- Express behavioral forwarding between Models with Port, Signal, Slot, and `useConnect`.
- Have Views subscribe only to the Snapshots they need for presentation.
- Have Views request actions from Models through exported Signals.
- Keep presentation-only state and behavior in Views.
- Do not use Context and Props as an application-wide reactive state propagation system.

These principles do not mean Models and Views must correspond one-to-one.

They mean structuring Models and Views each according to their own responsibilities, and connecting only the relationships they need.

## 9. AI Agents and Information Cohesion

Hooks carry an authoring cost in boilerplate and dependency management. I acknowledge that cost.

Still, the cost of writing code and the cost of understanding code are not the same thing.

AI agents can help write repetitive code and dependency arrays.

In that development environment, I place greater value on how narrow the scope of information needed to understand a piece of behavior is than on how few lines it takes to write.

When related information is cohesive, both humans and agents can read a concern's state, triggering conditions, and behavior in the same scope.

When related information is fragmented across many modules, they have to search through other modules and reconstruct the relationships between pieces of information.

Explicit dependencies have an authoring cost, but they carry information about the code's execution relationships.

Reducing boilerplate and preserving information cohesion are different design goals.

In an environment where AI agents participate in writing code, the relative weight we give to those two goals can shift.

I am not willing to give up separation of concerns and information cohesion just to lower the authoring cost of Hooks.

## Closing

Behavon was built from design experience with MVC, Qt's Signals and Slots, and React's Hooks.

MVC provides the principle of separating responsibilities across a system.

Qt's Signals and Slots provide a way to compose interactions among independent actors.

Hooks provide a way to separate concerns while keeping related information cohesive inside a single actor.

Behavon applies these three ideas to the design and composition of Models.

I do not recommend using Behavon as a global Store that holds all state and behavior of an application.

A React component tree is the structure of the screen. The structure of your Models should reflect the problems your application solves.

Do not make the structure of your Models depend on the structure of your Views.

Organize each according to its own responsibility, and connect the relationships you need.

## References

### Primary Sources and Academic Papers

- Reenskaug, T. (1979). [Models–Views–Controllers](https://doi.org/10.5281/zenodo.3676092). Xerox PARC.
- Parnas, D. L. (1972). [On the Criteria To Be Used in Decomposing Systems into Modules](https://doi.org/10.1145/361598.361623). Communications of the ACM, 15(12), 1053–1058.
- Stevens, W. P., Myers, G. J., & Constantine, L. L. (1974). [Structured Design](https://doi.org/10.1147/sj.132.0115). IBM Systems Journal, 13(2), 115–139.
- Gamma, E., Helm, R., Johnson, R., & Vlissides, J. (1994). Design Patterns: Elements of Reusable Object-Oriented Software. Addison-Wesley.

### Software Engineering Concepts

- [Model–View–Controller](https://en.wikipedia.org/wiki/Model%E2%80%93view%E2%80%93controller)
- [Separation of Concerns](https://en.wikipedia.org/wiki/Separation_of_concerns)
- [Information Hiding](https://en.wikipedia.org/wiki/Information_hiding)
- [Cohesion](https://en.wikipedia.org/wiki/Cohesion_%28computer_science%29)
- [Coupling](https://en.wikipedia.org/wiki/Coupling_%28computer_programming%29)
- [Observer Pattern](https://en.wikipedia.org/wiki/Observer_pattern)
- [Signals and Slots](https://en.wikipedia.org/wiki/Signals_and_slots)
- [Dependency Injection](https://en.wikipedia.org/wiki/Dependency_injection)

### Technical Documentation

- [Qt — Signals & Slots](https://doc.qt.io/qt-6/signalsandslots.html)
- [React — useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore)
- [React — useContext](https://react.dev/reference/react/useContext)
- [Behavon](https://github.com/behavon/behavon)
- [Behavon — Core Concepts](https://github.com/behavon/behavon/blob/main/docs/en/core-concepts.md)
