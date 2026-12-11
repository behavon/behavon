// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Behavon from "behavon";
import type { DiagnosticsSummary, FailureContextReport } from "behavon/inspector";
import { InspectorApp } from "../src/client/App.js";
import type { DevToolsClientAdapter, InspectorSnapshotBundle } from "../src/client/api/devtools-client.js";
import { DiagnosticsPanel } from "../src/client/components/DiagnosticsPanel.js";
import { copyTextToClipboard } from "../src/client/models/clipboard.js";
import { InspectorAppModel } from "../src/client/models/inspector-model.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * REVIEW-066 / BUG-094. These cases run the real copyTextToClipboard against jsdom. jsdom has neither
 * navigator.clipboard nor document.execCommand, so both are installed per case and removed afterwards.
 * They show which path ran and what it left in the DOM; they do not show what a browser pastes.
 */

const SAMPLE = "behavon-copy-sample-1 λ\nsecond line";
const EXISTING_VALUE = "existing note";

type SavedDescriptor = PropertyDescriptor | undefined;

function restoreOwnProperty(target: object, key: string, saved: SavedDescriptor): void {
  if (saved === undefined) {
    delete (target as Record<string, unknown>)[key];
  } else {
    Object.defineProperty(target, key, saved);
  }
}

interface FallbackObservation {
  readonly command: string;
  readonly node: HTMLTextAreaElement | null;
  readonly connected: boolean;
  readonly value: string | null;
  readonly selectionStart: number | null;
  readonly selectionEnd: number | null;
}

let savedClipboard: SavedDescriptor;
let savedExecCommand: SavedDescriptor;
let existing: HTMLTextAreaElement;
/** Every textarea whose select() ran, in call order. */
let selected: HTMLTextAreaElement[];
/** One entry per document.execCommand call, taken at the moment of the call. */
let execCalls: FallbackObservation[];

type PrimaryMode = "absent" | "accessor-throws" | "no-writeText" | "sync-throw" | "async-reject" | "success";

function installClipboard(mode: PrimaryMode): ReturnType<typeof vi.fn> {
  const writeText = vi.fn<(text: string) => Promise<void>>();
  if (mode === "absent") {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  } else if (mode === "accessor-throws") {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      get() {
        throw new Error("clipboard accessor refused");
      },
    });
  } else if (mode === "no-writeText") {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {} });
  } else {
    if (mode === "sync-throw") {
      writeText.mockImplementation(() => {
        throw new Error("writeText threw");
      });
    } else if (mode === "async-reject") {
      writeText.mockRejectedValue(new Error("NotAllowedError"));
    } else {
      writeText.mockResolvedValue(undefined);
    }
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  }
  return writeText;
}

type FallbackMode = "success" | "returns-false" | "missing" | "copy-throws";

function installExecCommand(mode: FallbackMode): void {
  if (mode === "missing") return;
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    writable: true,
    value: (command: string): boolean => {
      const node = selected.at(-1) ?? null;
      execCalls.push({
        command,
        node,
        connected: node?.isConnected ?? false,
        value: node?.value ?? null,
        selectionStart: node?.selectionStart ?? null,
        selectionEnd: node?.selectionEnd ?? null,
      });
      if (mode === "copy-throws") throw new Error("execCommand threw");
      return mode === "success";
    },
  });
}

/** The cleanup condition of BUG-094: nothing the copy made is left, and nothing else was touched. */
function expectNoTemporaryNodeLeft(): void {
  for (const node of selected) {
    expect(node.isConnected).toBe(false);
  }
  expect(Array.from(document.querySelectorAll("textarea"))).toEqual([existing]);
  expect(existing.isConnected).toBe(true);
  expect(existing.value).toBe(EXISTING_VALUE);
  expect([existing.selectionStart, existing.selectionEnd]).toEqual([2, 5]);
  expect(document.activeElement).toBe(existing);
  const values = Array.from(document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>("textarea, input")).map(
    (el) => el.value,
  );
  expect(values.some((value) => value.includes("behavon-copy-sample-1"))).toBe(false);
  expect(document.body.textContent).not.toContain("behavon-copy-sample-1");
}

beforeEach(() => {
  savedClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  savedExecCommand = Object.getOwnPropertyDescriptor(document, "execCommand");
  selected = [];
  execCalls = [];
  const originalSelect = HTMLTextAreaElement.prototype.select;
  vi.spyOn(HTMLTextAreaElement.prototype, "select").mockImplementation(function (this: HTMLTextAreaElement) {
    selected.push(this);
    originalSelect.call(this);
  });
  existing = document.createElement("textarea");
  existing.value = EXISTING_VALUE;
  document.body.appendChild(existing);
  existing.focus();
  existing.setSelectionRange(2, 5);
});

afterEach(() => {
  restoreOwnProperty(navigator, "clipboard", savedClipboard);
  restoreOwnProperty(document, "execCommand", savedExecCommand);
  vi.restoreAllMocks();
  existing.remove();
  for (const node of selected) node.remove();
});

describe("copyTextToClipboard (REVIEW-066, BUG-094)", () => {
  it("leaves the globals as jsdom ships them between cases", () => {
    expect(Object.getOwnPropertyDescriptor(navigator, "clipboard")).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(document, "execCommand")).toBeUndefined();
    expect(typeof navigator.clipboard).toBe("undefined");
    expect(typeof document.execCommand).toBe("undefined");
  });

  it("uses navigator.clipboard.writeText once and does not run the fallback when it succeeds", async () => {
    const writeText = installClipboard("success");
    installExecCommand("success");
    const appendSpy = vi.spyOn(document.body, "appendChild");

    await expect(copyTextToClipboard(SAMPLE)).resolves.toBe(true);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(SAMPLE);
    expect(execCalls).toHaveLength(0);
    expect(selected).toHaveLength(0);
    expect(appendSpy).not.toHaveBeenCalled();
    expectNoTemporaryNodeLeft();
  });

  describe.each<{ readonly primary: PrimaryMode; readonly writeTextCalls: number }>([
    { primary: "absent", writeTextCalls: 0 },
    { primary: "accessor-throws", writeTextCalls: 0 },
    { primary: "no-writeText", writeTextCalls: 0 },
    { primary: "sync-throw", writeTextCalls: 1 },
    { primary: "async-reject", writeTextCalls: 1 },
  ])("when navigator.clipboard is $primary", ({ primary, writeTextCalls }) => {
    it("copies through a connected, fully selected textarea and removes it", async () => {
      const writeText = installClipboard(primary);
      installExecCommand("success");

      await expect(copyTextToClipboard(SAMPLE)).resolves.toBe(true);

      expect(writeText).toHaveBeenCalledTimes(writeTextCalls);
      expect(execCalls).toHaveLength(1);
      const call = execCalls[0]!;
      expect(call.command).toBe("copy");
      expect(call.node).not.toBeNull();
      expect(call.node).not.toBe(existing);
      expect(call.connected).toBe(true);
      expect(call.value).toBe(SAMPLE);
      expect([call.selectionStart, call.selectionEnd]).toEqual([0, SAMPLE.length]);
      expect(call.node!.readOnly).toBe(true);
      expectNoTemporaryNodeLeft();
    });

    it("reports false when execCommand returns false, and removes the textarea", async () => {
      installClipboard(primary);
      installExecCommand("returns-false");

      await expect(copyTextToClipboard(SAMPLE)).resolves.toBe(false);

      expect(execCalls).toHaveLength(1);
      expect(execCalls[0]!.value).toBe(SAMPLE);
      expectNoTemporaryNodeLeft();
    });

    it("reports false when document.execCommand does not exist, and removes the textarea", async () => {
      installClipboard(primary);
      installExecCommand("missing");

      await expect(copyTextToClipboard(SAMPLE)).resolves.toBe(false);

      expect(execCalls).toHaveLength(0);
      expectNoTemporaryNodeLeft();
    });

    it("reports false when execCommand throws, and removes the textarea", async () => {
      installClipboard(primary);
      installExecCommand("copy-throws");

      await expect(copyTextToClipboard(SAMPLE)).resolves.toBe(false);

      expect(execCalls).toHaveLength(1);
      expect(selected).toHaveLength(1);
      expectNoTemporaryNodeLeft();
    });

    it("reports false without calling copy when select throws, and removes the textarea", async () => {
      installClipboard(primary);
      installExecCommand("success");
      vi.mocked(HTMLTextAreaElement.prototype.select).mockImplementation(function (this: HTMLTextAreaElement) {
        selected.push(this);
        throw new Error("select threw");
      });

      await expect(copyTextToClipboard(SAMPLE)).resolves.toBe(false);

      expect(selected).toHaveLength(1);
      expect(execCalls).toHaveLength(0);
      expectNoTemporaryNodeLeft();
    });
  });

  it("reports false and leaves nothing behind when appending to body throws", async () => {
    installClipboard("absent");
    installExecCommand("success");
    vi.spyOn(document.body, "appendChild").mockImplementationOnce(() => {
      throw new Error("append threw");
    });

    await expect(copyTextToClipboard(SAMPLE)).resolves.toBe(false);

    expect(execCalls).toHaveLength(0);
    expectNoTemporaryNodeLeft();
  });

  it("keeps an existing textarea intact over repeated copies that fail in different ways", async () => {
    installClipboard("async-reject");
    installExecCommand("copy-throws");
    for (let round = 0; round < 3; round += 1) {
      await expect(copyTextToClipboard(`${SAMPLE} #${round}`)).resolves.toBe(false);
      expectNoTemporaryNodeLeft();
    }
    installExecCommand("success");
    await expect(copyTextToClipboard(SAMPLE)).resolves.toBe(true);
    expectNoTemporaryNodeLeft();
    expect(selected).toHaveLength(4);
    expect(new Set(selected).size).toBe(4);
  });

  it("gives focus back when select() moves it to the temporary textarea (simulated; jsdom's select() does not focus)", async () => {
    installClipboard("absent");
    installExecCommand("success");
    const originalFocus = HTMLElement.prototype.focus;
    let focusedDuringCopy: Element | null = null;
    vi.mocked(HTMLTextAreaElement.prototype.select).mockImplementation(function (this: HTMLTextAreaElement) {
      selected.push(this);
      originalFocus.call(this);
      focusedDuringCopy = document.activeElement;
    });

    await expect(copyTextToClipboard(SAMPLE)).resolves.toBe(true);

    expect(focusedDuringCopy).toBe(selected[0]);
    expectNoTemporaryNodeLeft();
  });
});

describe("copy buttons that use the default helper (BUG-094)", () => {
  let root: ReturnType<typeof createRoot> | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    if (root !== null) act(() => root!.unmount());
    root = null;
    container?.remove();
    container = null;
    window.localStorage.clear();
    vi.useRealTimers();
  });

  function mount(element: React.ReactElement): HTMLDivElement {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(element));
    return container;
  }

  function expectOnlyExistingTextarea(): void {
    for (const node of selected) expect(node.isConnected).toBe(false);
    expect(Array.from(document.querySelectorAll("textarea"))).toEqual([existing]);
  }

  const bundle: InspectorSnapshotBundle = {
    sessions: [{ sessionId: "s1", kind: "offline", runtimeId: "rt-1", connected: true, createdAt: 1 }],
    activeSessionId: "s1",
    bridgeUrls: [],
    serverReachable: true,
    models: [],
    modelTotalCount: 0, modelStatusCounts: { active: 0, disposed: 0 },
    relationshipGraph: { models: [], relations: [] },
    events: [],
    drops: [],
    evaluations: [],
    signals: [],
    transactions: [],
  };

  const adapter: DevToolsClientAdapter = {
    importBrowserOfflineSession: () => {
      throw new Error("unused");
    },
    closeSession: async () => {},
    query: (async () => ({})) as DevToolsClientAdapter["query"],
    fetchWorkspaceSnapshot: async () => bundle,
    exportCurrentSession: async () => {
      throw new Error("unused");
    },
  };

  async function mountApp(): Promise<{ readonly host: HTMLDivElement; readonly dispose: () => void }> {
    const appModel = Behavon.createModel(InspectorAppModel, { adapter, persistState: false });
    const host = mount(<InspectorApp appModel={appModel} adapter={adapter} deepLinkBaseUrl="http://127.0.0.1:9229/" />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.querySelector('[data-testid="copy-agent-context-btn"]')).not.toBeNull();
    return { host, dispose: () => appModel.dispose() };
  }

  it("InspectorApp: Copy Agent Context and Copy Deep Link URL go through the fallback and clean up", async () => {
    installClipboard("async-reject");
    installExecCommand("success");
    const { host, dispose } = await mountApp();
    try {
      const button = host.querySelector<HTMLButtonElement>('[data-testid="copy-agent-context-btn"]')!;
      await act(async () => button.click());
      expect(button.textContent).toBe("Agent context copied");
      expect(execCalls).toHaveLength(1);
      expect(execCalls[0]!.value).toContain("The link does not identify the file");
      expect(host.textContent).toContain("Links do not identify this file");
      expect(execCalls[0]!.value).toContain("http://127.0.0.1:9229/?tab=");
      expectOnlyExistingTextarea();

      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
      });
      const linkItem = Array.from(host.querySelectorAll<HTMLElement>(".cmd-palette-label")).find(
        (el) => el.textContent === "Copy Deep Link URL",
      );
      expect(linkItem).toBeDefined();
      await act(async () => linkItem!.click());
      expect(button.textContent).toBe("Link copied");
      expect(execCalls).toHaveLength(2);
      expect(execCalls[1]!.value).toMatch(/^http:\/\/127\.0\.0\.1:9229\/\?tab=/);
      expectOnlyExistingTextarea();
    } finally {
      dispose();
    }
  });

  it("InspectorApp: a second copy keeps its mark for its own 1800 ms, and unmounting cancels the timer (REVIEW-070)", async () => {
    installClipboard("success");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { host, dispose } = await mountApp();
    try {
      const button = host.querySelector<HTMLButtonElement>('[data-testid="copy-agent-context-btn"]')!;
      const advance = async (ms: number) => {
        await act(async () => {
          vi.advanceTimersByTime(ms);
        });
      };
      await act(async () => button.click());
      expect(button.textContent).toBe("Agent context copied");
      await advance(1000);
      await act(async () => button.click());
      await advance(1000);
      expect(button.textContent).toBe("Agent context copied");
      await advance(799);
      expect(button.textContent).toBe("Agent context copied");
      await advance(1);
      expect(button.textContent).toBe("Copy Agent Context");

      const timersBeforeCopy = vi.getTimerCount();
      await act(async () => button.click());
      expect(vi.getTimerCount()).toBe(timersBeforeCopy + 1);
      act(() => root!.unmount());
      root = null;
      expect(vi.getTimerCount()).toBe(timersBeforeCopy);
    } finally {
      dispose();
    }
  });

  it("InspectorApp: shows Copy failed and leaves no textarea when the fallback throws", async () => {
    installClipboard("accessor-throws");
    installExecCommand("copy-throws");
    const { host, dispose } = await mountApp();
    try {
      const button = host.querySelector<HTMLButtonElement>('[data-testid="copy-agent-context-btn"]')!;
      await act(async () => button.click());
      expect(execCalls).toHaveLength(1);
      expect(button.textContent).toBe("Copy failed");
      expectOnlyExistingTextarea();
    } finally {
      dispose();
    }
  });

  const failureContext: FailureContextReport = {
    generatedAt: 3,
    live: true,
    totalFailures: 1,
    contexts: [
      {
        failure: {
          kind: "evaluation-error",
          eventType: "evaluation-completed",
          sequence: 50,
          timestamp: 2,
          operationId: 88,
          modelId: 3,
          modelName: "Hot",
          message: "Error: boom",
        },
        recentEvaluations: [],
        causalChain: { steps: [], truncatedStepCount: 0, unobservedBoundaries: [] },
        surroundingActivity: [],
        relatedAnomalies: [],
        completeness: "exact",
        markdownBrief: "## behavon-copy-sample-1 failure brief",
      },
    ],
  };

  const emptySummary: DiagnosticsSummary = {
    generatedAt: 1000,
    windowed: true,
    truncated: false,
    droppedEventCount: 0,
    totalEvaluations: 0,
    totalWastedCommits: 0,
    totalRetries: 0,
    totalErrors: 0,
    totalSignalInvocations: 0,
    slowModels: [],
    wastedModels: [],
    errorModels: [],
    retryModels: [],
    duplicateConnections: [],
    topSignals: [],
  };

  it.each<{ readonly fallback: FallbackMode; readonly label: string }>([
    { fallback: "success", label: "Copied" },
    { fallback: "copy-throws", label: "Copy failed" },
  ])("DiagnosticsPanel without an injected copyText: fallback $fallback shows $label and cleans up", async ({ fallback, label }) => {
    installClipboard("absent");
    installExecCommand(fallback);
    const host = mount(
      <DiagnosticsPanel
        summary={emptySummary}
        onSelectModel={vi.fn()}
        onTraceOperation={vi.fn()}
        failureContext={failureContext}
      />,
    );
    const copy = host.querySelector<HTMLButtonElement>('[data-testid="diagnostics-copy-failure-brief"]')!;
    await act(async () => copy.click());
    expect(execCalls).toHaveLength(1);
    expect(execCalls[0]!.value).toBe("## behavon-copy-sample-1 failure brief");
    expect(copy.textContent).toBe(label);
    expectOnlyExistingTextarea();
  });
});
