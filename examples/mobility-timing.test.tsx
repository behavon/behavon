// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MobilityScreen } from "./mobility-analytics-screen";
import type { Request, Response } from "./mobility-analytics";
import { WORDS } from "./mobility-types";

it.each(["ko", "en"] as const)("labels callback frequency as rAF/s rather than displayed fps (%s)", async lang => {
  const host = document.createElement("div");
  const root = createRoot(host);
  let request!: Request;
  let respond!: (response: Response) => void;
  let frame!: FrameRequestCallback;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("Worker", class {
    onmessage!: (event: { data: Response }) => void;
    constructor() { respond = data => this.onmessage({ data }); }
    postMessage(value: Request) { request = value; }
    terminate() {}
  });
  try {
    await act(async () => root.render(<MobilityScreen lang={lang} benchmark={true} />));
    await act(async () => host.querySelector<HTMLButtonElement>("button.primary")!.click());
    for (let i = 0; i < 4; i++) frame(performance.now());
    await act(async () => respond({ id: request.id, type: "result", size: 100000, prepareMs: 1,
      result: { stats: Array(WORDS).fill(0), backend: "js", reason: "auto → JS", elapsed: 1, initMs: 0, blocks: 2 } }));
    await act(async () => { frame(performance.now()); frame(performance.now()); });
    expect(host.textContent).toContain("rAF/s");
    expect(host.textContent).not.toMatch(/\d fps/);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
