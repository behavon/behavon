import { describe, expect, it, vi } from "vitest";
import { attachPageLifecycle } from "../src/client/main.js";

function createPageTransitionEvent(type: "pagehide" | "pageshow", persisted: boolean): Event {
  const event = new Event(type);
  Object.defineProperty(event, "persisted", { value: persisted, enumerable: true });
  return event;
}

describe("attachPageLifecycle (BUG-056 bfcache handling)", () => {
  it("does not dispose appModel on bfcache pagehide (persisted=true) and refreshes on bfcache pageshow", () => {
    const model = { dispose: vi.fn(), refreshNow: vi.fn() };
    const detach = attachPageLifecycle(window, model);
    try {
      // Entering bfcache
      window.dispatchEvent(createPageTransitionEvent("pagehide", true));
      expect(model.dispose).not.toHaveBeenCalled();

      // Restored from bfcache
      window.dispatchEvent(createPageTransitionEvent("pageshow", true));
      expect(model.refreshNow).toHaveBeenCalledTimes(1);
      expect(model.dispose).not.toHaveBeenCalled();

      // Normal pageshow (persisted=false) does not trigger extra refresh
      window.dispatchEvent(createPageTransitionEvent("pageshow", false));
      expect(model.refreshNow).toHaveBeenCalledTimes(1);

      // Final real unload (persisted=false) disposes once and detaches listeners
      window.dispatchEvent(createPageTransitionEvent("pagehide", false));
      expect(model.dispose).toHaveBeenCalledTimes(1);

      // Subsequent events after disposal are no-ops
      window.dispatchEvent(createPageTransitionEvent("pagehide", false));
      window.dispatchEvent(createPageTransitionEvent("pageshow", true));
      expect(model.dispose).toHaveBeenCalledTimes(1);
      expect(model.refreshNow).toHaveBeenCalledTimes(1);
    } finally {
      detach();
    }
  });
});
