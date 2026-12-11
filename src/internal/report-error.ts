type UncaughtErrorListener = (error: unknown) => void;
type SinkRegistry = Record<symbol, Set<UncaughtErrorListener> | undefined>;

const SINK_KEY = Symbol.for("behavon.internal.reportErrorSink");

/** Subscribe to uncaught errors reported by the Behavon runtime. Used by behavon/testing. */
export function subscribeUncaughtError(listener: UncaughtErrorListener): () => void {
  const registry = globalThis as SinkRegistry;
  let sinks = registry[SINK_KEY];
  if (sinks === undefined) {
    sinks = new Set<UncaughtErrorListener>();
    registry[SINK_KEY] = sinks;
  }
  sinks.add(listener);
  return () => {
    sinks.delete(listener);
    if (sinks.size === 0 && registry[SINK_KEY] === sinks) {
      delete registry[SINK_KEY];
    }
  };
}

/** For a failure no caller can receive: reported the way React reports an uncaught render error. */
export function reportUncaughtError(error: unknown): void {
  const sinks = (globalThis as SinkRegistry)[SINK_KEY];
  if (sinks !== undefined && sinks.size > 0) {
    for (const sink of [...sinks]) {
      try {
        sink(error);
      } catch {
        // Keep delivering to remaining listeners.
      }
    }
    return;
  }
  if (typeof reportError === "function") {
    reportError(error);
    return;
  }
  if (typeof window === "object" && typeof window.ErrorEvent === "function") {
    const event = new window.ErrorEvent("error", {
      bubbles: true,
      cancelable: true,
      message: typeof error === "object" && error !== null && typeof (error as { message?: unknown }).message === "string"
        ? String((error as { message: string }).message)
        : String(error),
      error,
    });
    if (!window.dispatchEvent(event)) return;
  } else {
    const host = (globalThis as { process?: { emit?: (event: string, error: unknown) => boolean } }).process;
    if (typeof host === "object" && typeof host.emit === "function") {
      host.emit("uncaughtException", error);
      return;
    }
  }
  console.error(error);
}
