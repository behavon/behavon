import { inspectModelInstanceForTests } from "../../src/internal/model-inspection";

/** The latest committed output of a Model instance, as another Model would read it with useModel. */
export function outputOf(instance: object): unknown {
  return inspectModelInstanceForTests(instance).output;
}

/** Waits for scheduled Model re-evaluations and their Effects, which run in the next microtask. */
export function settle(): Promise<void> {
  return Promise.resolve();
}

/** Waits a macrotask, for Promise chains to resolve (useFuture with fetch, async response bodies). */
export function settleChain(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}
