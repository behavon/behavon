// @vitest-environment jsdom
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnomaliesReport, AnomalyIncident, DiagnosticsSummary, FailureContextReport } from "behavon/inspector";
import { sessionSupports } from "../src/client/api/devtools-client.js";
import { DiagnosticsPanel, countActiveAnomalies } from "../src/client/components/DiagnosticsPanel.js";
import type { UiSessionInfo } from "../src/shared/protocol.js";

let mountedRoot: ReturnType<typeof createRoot> | null = null;
let mountedContainer: HTMLDivElement | null = null;

afterEach(() => {
  if (mountedRoot !== null) {
    act(() => mountedRoot!.unmount());
    mountedRoot = null;
  }
  mountedContainer?.remove();
  mountedContainer = null;
});

function mount(element: React.ReactElement): HTMLDivElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  mountedContainer = container;
  mountedRoot = createRoot(container);
  act(() => mountedRoot!.render(element));
  return container;
}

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

describe("DiagnosticsPanel disposed-access switch", () => {
  it("shows the switch only when a toggle handler is given and reports the new value", () => {
    const withoutSwitch = mount(
      <DiagnosticsPanel summary={emptySummary} onSelectModel={vi.fn()} onTraceOperation={vi.fn()} />,
    );
    expect(withoutSwitch.querySelector('[data-testid="diagnostics-track-disposed-access"]')).toBeNull();
    act(() => mountedRoot!.unmount());
    mountedRoot = null;

    const onToggle = vi.fn();
    const container = mount(
      <DiagnosticsPanel
        summary={emptySummary}
        onSelectModel={vi.fn()}
        onTraceOperation={vi.fn()}
        trackDisposedAccess={false}
        onToggleDisposedAccess={onToggle}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('[data-testid="diagnostics-track-disposed-access"]')!;
    expect(input.checked).toBe(false);
    act(() => input.click());
    expect(onToggle).toHaveBeenCalledWith(true);
  });
});

describe("DiagnosticsPanel experimental sections", () => {
  const incident: AnomalyIncident = {
    incidentId: "evaluation-storm:Model#3:10",
    ruleId: "evaluation-storm",
    severity: "warning",
    targetKey: "Model#3",
    modelId: 3,
    modelName: "Hot",
    title: "Hot evaluated 20 times in 1000 ms",
    summary: "",
    suggestion: "Trace a sample operation backward.",
    occurrenceCount: 20,
    peakValue: 20,
    thresholdValue: 15,
    unit: "count/window",
    firstTimestamp: 1,
    lastTimestamp: 2,
    firstSequence: 10,
    lastSequence: 40,
    sampleOperationIds: [77],
    activeNow: true,
    completeness: "exact",
  };
  const anomalies: AnomaliesReport = {
    generatedAt: 3,
    referenceTimestamp: 3,
    live: true,
    paused: false,
    windowed: true,
    truncated: false,
    droppedEventCount: 0,
    totalIncidents: 1,
    countsBySeverity: { info: 0, warning: 1, critical: 0 },
    incidents: [incident],
  };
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
        markdownBrief: "## Behavon failure: evaluation-error in Hot",
      },
    ],
  };

  it("lists anomalies with a trace button, shows the latest failure and copies its brief", async () => {
    const onTraceOperation = vi.fn();
    const copyText = vi.fn(async () => true);
    const container = mount(
      <DiagnosticsPanel
        summary={emptySummary}
        onSelectModel={vi.fn()}
        onTraceOperation={onTraceOperation}
        anomalies={anomalies}
        failureContext={failureContext}
        copyText={copyText}
      />,
    );
    const anomalySection = container.querySelector('[data-testid="diagnostics-anomalies"]')!;
    expect(anomalySection.textContent).toContain("Hot evaluated 20 times");
    expect(anomalySection.textContent).toContain("active");
    act(() => anomalySection.querySelector<HTMLButtonElement>(".trace-btn")!.click());
    expect(onTraceOperation).toHaveBeenCalledWith(77, "backward");

    expect(container.querySelector('[data-testid="diagnostics-failure"]')!.textContent).toContain("Error: boom");
    const copy = container.querySelector<HTMLButtonElement>('[data-testid="diagnostics-copy-failure-brief"]')!;
    await act(async () => copy.click());
    expect(copyText).toHaveBeenCalledWith("## Behavon failure: evaluation-error in Hot");
    expect(copy.textContent).toBe("Copied");
  });

  describe("copy mark of the failure brief (REVIEW-069)", () => {
    const withBrief = (markdownBrief: string): FailureContextReport => ({
      ...failureContext,
      contexts: [{ ...failureContext.contexts[0]!, markdownBrief }],
    });
    const panel = (copyText: (text: string) => Promise<boolean>, report: FailureContextReport = failureContext) => (
      <DiagnosticsPanel
        summary={emptySummary}
        onSelectModel={vi.fn()}
        onTraceOperation={vi.fn()}
        failureContext={report}
        copyText={copyText}
      />
    );
    const button = (host: HTMLElement) =>
      host.querySelector<HTMLButtonElement>('[data-testid="diagnostics-copy-failure-brief"]')!;
    const advance = async (ms: number) => {
      await act(async () => {
        vi.advanceTimersByTime(ms);
      });
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("clears Copied after 1800 ms", async () => {
      const host = mount(panel(async () => true));
      await act(async () => button(host).click());
      expect(button(host).textContent).toBe("Copied");
      await advance(1799);
      expect(button(host).textContent).toBe("Copied");
      await advance(1);
      expect(button(host).textContent).toBe("Copy AI Failure Brief");
    });

    it("clears Copy failed after 1800 ms and a retry can succeed", async () => {
      const copyText = vi.fn<(text: string) => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValue(true);
      const host = mount(panel(copyText));
      await act(async () => button(host).click());
      expect(button(host).textContent).toBe("Copy failed");
      await advance(1000);
      await act(async () => button(host).click());
      expect(button(host).textContent).toBe("Copied");
      // The timer of the failed attempt must not cut the newer mark short.
      await advance(1000);
      expect(button(host).textContent).toBe("Copied");
      await advance(800);
      expect(button(host).textContent).toBe("Copy AI Failure Brief");
    });

    it("keeps Copied over a re-render with the same brief and drops it when the brief changes", async () => {
      const copyText = async () => true;
      const host = mount(panel(copyText));
      await act(async () => button(host).click());
      expect(button(host).textContent).toBe("Copied");

      // A poll delivers a new report object with the same brief.
      act(() => mountedRoot!.render(panel(copyText, withBrief(failureContext.contexts[0]!.markdownBrief))));
      expect(button(host).textContent).toBe("Copied");

      act(() => mountedRoot!.render(panel(copyText, withBrief("## Behavon failure: another one"))));
      expect(button(host).textContent).toBe("Copy AI Failure Brief");
    });

    it("does not mark a new brief as copied when the copy of the old one finishes late", async () => {
      let finish!: (ok: boolean) => void;
      const copyText = () => new Promise<boolean>((resolve) => (finish = resolve));
      const host = mount(panel(copyText));
      await act(async () => button(host).click());
      act(() => mountedRoot!.render(panel(copyText, withBrief("## Behavon failure: another one"))));
      await act(async () => finish(true));
      expect(button(host).textContent).toBe("Copy AI Failure Brief");
    });

    it("leaves no timer behind when the panel goes away", async () => {
      // The runner's own timeout for this test is already a fake timer here, so compare with the start.
      const timersAtStart = vi.getTimerCount();
      const host = mount(panel(async () => true));
      await act(async () => button(host).click());
      expect(vi.getTimerCount()).toBe(timersAtStart + 1);
      act(() => mountedRoot!.unmount());
      mountedRoot = null;
      expect(vi.getTimerCount()).toBe(timersAtStart);
    });
  });

  it("hides the sections of reports the session does not provide", () => {
    const container = mount(
      <DiagnosticsPanel summary={emptySummary} onSelectModel={vi.fn()} onTraceOperation={vi.fn()} />,
    );
    for (const id of ["anomalies", "pending", "failure", "performance"]) {
      expect(container.querySelector(`[data-testid="diagnostics-${id}"]`)).toBeNull();
    }
    expect(container.querySelector('[data-testid="diagnostics-slow-models"]')).not.toBeNull();
  });

  it("counts active warning anomalies for the tab badge, but not for an offline session", () => {
    expect(countActiveAnomalies(anomalies)).toBe(1);
    expect(countActiveAnomalies({ ...anomalies, live: false })).toBe(0);
    expect(countActiveAnomalies({ ...anomalies, incidents: [{ ...incident, severity: "info" }] })).toBe(0);
    expect(countActiveAnomalies(undefined)).toBe(0);
  });

  it("asks a live or remote session for capabilities and trusts local sessions", () => {
    const base = { sessionId: "s", runtimeId: "r", connected: true, createdAt: 0 } as const;
    expect(sessionSupports({ ...base, kind: "live" }, "anomalies-v1")).toBe(false);
    expect(sessionSupports({ ...base, kind: "live", capabilities: ["anomalies-v1"] }, "anomalies-v1")).toBe(true);
    expect(sessionSupports({ ...base, kind: "offline" }, "anomalies-v1")).toBe(true);
    expect(
      sessionSupports({ ...base, kind: "offline", remote: {} as NonNullable<UiSessionInfo["remote"]> }, "anomalies-v1"),
    ).toBe(false);
  });
});
