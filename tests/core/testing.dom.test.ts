// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import Behavon, { type Model, type Signal } from "behavon";
import { createTestDriver, drain } from "behavon/testing";

interface DomFailPort {
  fail: Signal<[]>;
}

const domFailPort = Behavon.createPort<DomFailPort>({
  fail: Behavon.SignalType(),
});

const DomFailModel: Model<Error, number, DomFailPort> = (boom) => {
  const [broken, setBroken] = Behavon.useState(false);
  const fail = Behavon.useCallback(() => {
    setBroken(true);
  }, []);
  Behavon.useSignal(domFailPort, "fail", fail);
  Behavon.useExport(domFailPort, "fail");
  if (broken) {
    throw boom;
  }
  return 0;
};

describe("behavon/testing in jsdom", () => {
  it("captures scheduled failure without leaking to reportError, window error, or console.error", async () => {
    const boom = new Error("dom scheduled boom");
    const windowErrors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      event.preventDefault();
      windowErrors.push(event.error);
    };
    window.addEventListener("error", onError);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const reportErrorSpy = typeof globalThis.reportError === "function"
      ? vi.spyOn(globalThis, "reportError").mockImplementation(() => {})
      : undefined;

    const driver = createTestDriver(DomFailModel, boom);
    try {
      await expect(driver.step(() => {
        driver.ref.fail();
      })).rejects.toBe(boom);

      await drain();
      expect(windowErrors).toEqual([]);
      expect(consoleSpy).not.toHaveBeenCalled();
      if (reportErrorSpy) {
        expect(reportErrorSpy).not.toHaveBeenCalled();
      }
      expect(driver.alive).toBe(false);
    } finally {
      window.removeEventListener("error", onError);
      driver.dispose();
    }
  });

  it("resolves drain() under vi.useFakeTimers() in jsdom", async () => {
    vi.useFakeTimers();
    try {
      let ran = false;
      Promise.resolve().then(() => {
        ran = true;
      });
      await drain();
      expect(ran).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
