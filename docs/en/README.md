# Behavon documentation

Behavon is a library for writing state and behavior outside React with React Hook syntax.

## Introduction

- [Getting started](./getting-started.md): installation, a first Model, connecting to React
- [Core concepts](./core-concepts.md): Model, instance, Port, Signal and Slot, snapshot, errors and termination
- [Scheduling](./scheduling.md): when, and how many times, a Model is evaluated again after you change state
- [Lifecycle](./lifecycle.md): what happens when an instance is created and terminated, and what is cleaned up
- [Testing Models](./testing.md): creating a Model without a View, calling Signals, waiting, and reading published values
- [Handling state with machines](./machines.md): building machines that change state with rules, starting small
- [Lint setup](./lint.md): checking the Hook rules

## API

### Model

- [`createModel()`](./api/createModel.md): runs a Model and creates an instance.
- [`createPort()`](./api/createPort.md): declares the names and types a Model exposes.
- [`useModel()`](./api/useModel.md): reads another instance's result.
- [`usePort()`](./api/usePort.md): uses what another instance exposes.
- [`TypedModelRef`](./api/TypedModelRef.md): the type for receiving an instance.
- [`createId()`](./api/createId.md): creates snapshot, state, and transaction identifiers.
- [`getInterface()`](./api/getInterface.md): lists the Signals and Slots registered on an instance.

### State

- [`useState()`](./api/useState.md)
- [`useArrayState()`](./api/useArrayState.md)
- [`useReducer()`](./api/useReducer.md)
- [`useMutable()`](./api/useMutable.md)
- [`useSelection()`](./api/useSelection.md)
- [`useMemo()`](./api/useMemo.md)
- [`useCallback()`](./api/useCallback.md)
- [`useEffect()`](./api/useEffect.md)
- [`useSyncExternalStore()`](./api/useSyncExternalStore.md)

### Signal and Slot

- [`useSignal()`](./api/useSignal.md): creates a Signal that sends a command or an event.
- [`useSlot()`](./api/useSlot.md): creates a Slot that receives a Signal.
- [`useConnect()`](./api/useConnect.md): connects a Signal to a Slot.
- [`useListen()`](./api/useListen.md)
- [`useExport()`](./api/useExport.md): opens Signals and snapshot ids to the outside.

### Rules

- [`createRules()` · `Fact` · `useRules()`](./api/useRules.md)

### Time Models

- [Heartbeat · Deadline](./api/time.md)

### Showing values outside

- [`useSnapshot()`](./api/useSnapshot.md): publishes a value.
- [`subscribe()` / `getSnapshot()`](./api/subscribe.md): reads a published value.

### Async

- [`useFuture()` · `futureDiagnostics`](./api/useFuture.md): runs async work and tracks its state.
- [`createResource()` / `useResource()`](./api/useResource.md): manages an external resource that is opened and closed.

### Rewriting machines

- [`createMachine()` / `useMachine()`](./api/useMachine.md): keeps a state and a list of rules that change it inside a Model.

### Advanced

- [`useLabelState()` / `transaction`](./api/transaction.md): commits or rolls back several state changes at once.

### Testing

- [`behavon/testing`](./api/testing.md): drives Models step by step without a View, with a virtual clock and error capture.

### DevTools

- [`behavon/inspector`](./api/inspector.md): records what a running Behavon does and shows it to the DevTools hosts.
