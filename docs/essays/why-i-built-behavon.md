# What I Found in React Hooks — and Why I Built Behavon

English | [한국어](./why-i-built-behavon.ko.md)

*30 years of programming, separation of concerns, information cohesion, and the road not taken.*

## 1. My Native Programming Language

I have been programming for 30 years. If programming languages can be considered native languages, mine is C++.

C++ gives developers considerable freedom. It offers many ways to bypass the constraints of the language. I have used various techniques for the sake of convenience. I also like `friend` and `goto`.

I do not reject programming techniques on principle. If a technique offers convenience, I use it. What matters is understanding the cost of that convenience.

Through my experience, I have learned to be wary not of particular syntax or programming paradigms, but of structures in which the spread of complexity cannot be predicted.

## 2. How Long Does a Small Program Remain Small?

In the late 1990s, I used Visual Basic to prototype applications.

Visual Basic was a good tool for building small programs. The problem began when a prototype received a positive response. I was asked to extend the existing program into a product.

As features accumulated, the limitations of the structure became apparent. Beyond a certain scale, developers know that rewriting the program would be the better choice. But committing to a rewrite in the middle of a project is difficult.

Code is introduced to work around structural limitations, followed by more code to work around those workarounds.

In a small program, most design choices are tolerable. Whether there are several global variables, one store, or a hundred stores makes little difference as long as the developer can manage the complexity.

But developers cannot determine how long a program will remain small.

This does not mean that we must predict future requirements. It means that I want to avoid situations where unforeseen requirements force a rewrite of the existing structure.

## 3. Why I Did Not Adopt Redux or Context

I was an early React user. But I did not adopt Redux or Context as the primary means of managing application state.

When I first encountered Redux, my reaction was:

"This is a singleton."

Redux does not enforce the singleton pattern. Context can provide different instances through different providers.

However, an architecture in which concerns throughout an application access a central store can introduce problems similar to those I had encountered with singletons in C++.

Accessing state is convenient. But that convenience comes from removing the need to design state ownership and relationships between concerns.

Consider such an architecture in a project with 1,500 source files.

If changing a piece of state requires investigating the code that references it, the convenience of state access becomes a maintenance cost.

I built my own state management structure. I taught my development team not to use Context as a state management mechanism.

The use of singletons is not a problem in itself. Using singleton-like structures requires an understanding of the scope of the dependencies they create.

## 4. I Used to Dislike Hooks

When Hooks were introduced, I did not understand why they were necessary.

Functions are reevaluated, state must be preserved through dedicated APIs, and Hook calls are subject to ordering constraints. Closures and dependency arrays must be taken into account.

If existing programming techniques are sufficient to build applications, why should I accept these costs?

I saw Hooks as complex syntax intended to replace an existing programming model. I had not considered separation of concerns as a design motivation.

Then I began to look at Hooks from the perspective of separation of concerns.

Once I understood that perspective, the costs I had considered unnecessary became acceptable.

## 5. Separation of Concerns and Information Cohesion

I like separation of concerns.

But there is something I dislike more: information fragmentation.

I dislike structures that require opening multiple files, tracing function arguments and return values, and examining the implementations of other modules to understand a single concern.

I prefer 100 lines of code expressing one cohesive concern to code fragmented across multiple files.

When developing React applications, I dislike the proliferation of TypeScript files.

What passes for modularization during development sometimes amounts to distributing a single concern across multiple files rather than creating independent modules.

If code is not reused, cannot be changed independently, and must be read together to understand a single concern, what value does separating it into files provide?

Separation of concerns and information fragmentation are not the same thing.

What I found in Hooks was a programming model that allows concerns to be separated while preserving information cohesion.

```typescript
const derived = useMemo(() => {
    // Computational concern
}, [a, b]);

const execute = useCallback(() => {
    // Behavioral concern
}, [c, d]);

useEffect(() => {
    // Resource and lifecycle concern
    return () => {
        // Cleanup
    };
}, [e]);
```

These three concerns exist within the same lexical scope.

There is no need to introduce interfaces or pass arguments for the purpose of sharing information. Closures provide access to the information each concern requires.

Each concern has its own closure boundary and dependencies. These boundaries are not a matter of coding conventions. They are reflected in the execution and update semantics of the runtime.

Two concerns can be placed within a single Effect. In that case, the code expresses that their execution boundaries have been combined. Combining concerns for optimization is also a choice available to the developer.

I have not encountered a better tool than Hooks for achieving both separation of concerns and information cohesion.

## 6. Are Dependency Arrays a Cost?

When writing React components, I make it a practice to use `useMemo` and `useCallback` for computed values and functions defined within the component.

The purpose is not limited to improving performance. I want to identify and express dependencies when writing the code.

Omitting a dependency array does not eliminate dependencies. Those dependencies exist within the closure.

A dependency array expresses those relationships as the conditions under which a concern is updated.

With an understanding of closures, writing dependency arrays is not difficult.

I wonder whether some of the complaints about dependency management arise from understanding closures as a syntactic feature without recognizing their value as a means of encapsulating and composing concerns.

Before I understood the value of separation of concerns, I also perceived dependency management as a cost.

## 7. Performance and Optimizability

Over the course of nearly ten years of using React, I have written thousands of components. One of my projects alone involved around 600 components.

The difficult part of working on projects of that scale was not writing the components. It was dealing with the moments when computationally expensive components executed together.

During the era of class components, I optimized applications by setting breakpoints and tracing execution paths.

Hooks made optimization easier.

Computations and behaviors are separated into concerns, and their dependencies are expressed in the code.

I can use developer tools to identify a bottleneck and change the execution conditions or implementation of the concern responsible for it.

A component written with its closures and dependencies in mind requires a different amount of optimization effort from one written without such consideration.

Hooks introduce costs through function reevaluation, dependency comparison, and cache maintenance.

I accept those costs.

What I gain in return is a structure that makes performance easier to improve.

In large applications, performance is not determined by the efficiency of the initial implementation alone. The ability to identify and eliminate bottlenecks is also a factor.

## 8. Not Every Operation Needs to Run Through Hooks

Preferring Hooks does not mean that every operation must be implemented through Hooks.

If an operation becomes a bottleneck, it can be moved into a JavaScript loop or an independent routine using `requestAnimationFrame`.

If concerns have been separated, there is no need to change the architecture of the application.

Consider a 3D application running on a smartphone with limited resources.

When 3D rendering determines application performance, an occasional 50 ms response delay in the general UI may be an acceptable cost.

If that cost is predictable and its impact on 3D rendering can be controlled, 3D rendering is where optimization efforts should be directed.

There is no reason to impose the same performance requirements on every concern.

Hooks do not need to execute high-frequency operations. They can manage the creation, configuration, connections, and lifecycle of the routines that perform those operations.

A good programming model does not force every operation into a single execution model.

It allows developers to choose an execution model suited to each concern while preserving the structure of the program.

## 9. Why I Disagree with the Current Direction of React

React describes `useMemo` and `useCallback` as performance optimization tools. It describes `useEffect` as a means of synchronization with external systems.

React Compiler is evolving toward the automation of manual memoization.

From the perspective of a rendering engine, this is a reasonable direction.

But the value I found in Hooks was not rendering optimization.

`useMemo` and `useCallback` are tools for separating computational and behavioral concerns, expressing their dependencies, and defining their update boundaries.

`useEffect` is a tool for separating concerns that involve lifecycles.

Optimizing execution through a compiler and expressing concern boundaries in source code are different problems.

I believe that the success of Redux and the adoption of centralized state management also contributed to this shift in perception.

In an architecture where state and behavior reside in a central store, there are fewer opportunities to use Hooks for the encapsulation and composition of stateful concerns.

Hooks can come to be perceived as a set of rules for implementing user interfaces rather than a programming model for composing concerns.

I do not know the extent to which this influenced the evolution of the React ecosystem.

But there is a difference between the value I found in Hooks and the value React emphasizes today.

## 10. Hooks and Rendering Are Not the Same Thing

I believe that criticism of Hooks often conflates the characteristics of Hooks with those of rendering.

Preserving state across function evaluations, separating concerns through closures, and updating computations and behaviors based on dependencies do not require rendering.

Separating evaluation from commit, retrying and discarding evaluations, and managing resource lifecycles based on committed state are not specific to rendering either.

Component trees, reconciliation, DOM updates, and the relationship between Effects and painting, on the other hand, are execution semantics shaped by the requirements of rendering.

Without distinguishing between the two, the constraints of rendering can be mistaken for the constraints of Hooks.

I wanted to separate them.

What could we build if the Hooks programming model were not bound to the structure and lifecycle of a user interface?

## 11. Why I Built Behavon

In Behavon, a Model represents a major concern.

Within a Model, `useMemo`, `useCallback`, and `useEffect` represent computational, behavioral, and lifecycle-related sub-concerns.

These sub-concerns share information within the same lexical scope.

Relationships between major concerns are established through Model dependencies, Ports, Signals, and Slots.

The design principles of Behavon are:

- Separation of concerns
- Cohesion of related information
- Explicit dependencies between concerns
- Ownership and lifecycle management of state and resources
- Optimization at the level of individual concerns

Behavon does not enforce the purity of functional programming.

Mutable state can be used when needed. Imperative routines can be used when appropriate.

The objective is not to preserve a particular programming paradigm, but to create a structure in which complexity can be managed.

Rendering is not a prerequisite for such a structure.

## 12. The Road Not Taken

I do not dislike React.

I am disappointed by its direction because React allowed me to discover something I had not found in other programming tools.

Through Hooks, React created a programming model that combines function composition with the persistence of stateful instances.

It could serve as a tool for building user interfaces, but it could also serve as a tool for constructing application architectures.

I wanted React to explore the latter possibility.

Instead, React has continued to evolve around rendering. Given the purpose of React, this is an understandable choice.

But that choice does not need to define the possibilities of Hooks as a programming model.

I did not build Behavon just to use React Hooks outside React.

I built it to develop the possibilities of separation of concerns and information cohesion that I discovered in React, beyond the boundaries of rendering.

**Behavon is an attempt to implement the evolutionary path that React did not take.**
