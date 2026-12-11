// @vitest-environment jsdom
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { ModelInspection } from "behavon/inspector";
import { ModelInspectorPanel } from "../src/client/components/ModelInspectorPanel.js";

let mountedRoot: ReturnType<typeof createRoot> | null = null;
let mountedContainer: HTMLDivElement | null = null;

afterEach(() => {
  if (mountedRoot !== null) {
    act(() => {
      mountedRoot!.unmount();
    });
    mountedRoot = null;
  }
  if (mountedContainer !== null) {
    mountedContainer.remove();
    mountedContainer = null;
  }
});

function mount(element: React.ReactElement): HTMLDivElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  mountedContainer = container;
  mountedRoot = createRoot(container);
  act(() => {
    mountedRoot!.render(element);
  });
  return container;
}

// BUG-210: the Inspector serializes a useListen Hook as a connect Hook with `listener: true`,
// whose destination is the owning Model and which has no Slot name.
function model(): ModelInspection {
  return {
    id: 7,
    name: "ListenerModel",
    status: "active",
    createdAt: 0,
    evaluationCount: 1,
    commitCount: 1,
    scheduled: false,
    evaluating: false,
    hasTerminalError: false,
    input: undefined,
    queuedInputCount: 0,
    output: undefined,
    hooks: [
      { index: 0, kind: "connect", listener: true, connectionId: 3, order: 3, sourceModelId: 2, signal: "changed", destinationModelId: 7, callbackName: "onChanged", status: "active" },
      { index: 1, kind: "connect", connectionId: 4, order: 4, sourceModelId: 2, signal: "changed", destinationModelId: 5, slot: "apply", status: "active" },
    ],
    ports: { endpoints: [], snapshots: [] },
    observerModelIds: [],
  };
}

it("renders a rules Hook with its bindings and facts", () => {
  const container = mount(
    <ModelInspectorPanel
      detail={{ found: true, live: true, model: { ...model(), hooks: [{
        index: 0,
        kind: "rules",
        signals: { failure: { sourceModelId: 2, signal: "changed" }, unused: null },
        rules: { recent: { facts: { items: {
          kind: "take", input: "failure", count: 1, max: 1, within: null, itemCount: 1, items: [{ at: 0, value: "x" }],
        } } } },
        decisions: { act: ["recent"] },
        clock: { custom: false, last: null },
      }] } }}
      evaluations={[]}
      onSelectModel={() => {}}
      onTraceOperation={() => {}}
    />,
  );
  const text = container.textContent ?? "";
  expect(text).toContain("useRules");
  expect(text).toContain("failure");
  expect(text).toContain("recent");
});

describe("BUG-210: useListen Hook display", () => {
  it("names a listener Hook useListen and shows its receiver as this Model's listener", () => {
    const container = mount(
      <ModelInspectorPanel
        detail={{ found: true, live: true, model: model() }}
        evaluations={[]}
        onSelectModel={() => {}}
        onTraceOperation={() => {}}
      />,
    );
    const text = container.textContent ?? "";
    expect(text).toContain("useListen");
    expect(text).not.toContain("Model #7.?");
    expect(text).toContain("Model #7 listener");
    expect(text).toContain("ƒ onChanged");
    // A useConnect Hook keeps its heading and Slot name.
    expect(text).toContain("useConnect");
    expect(text).toContain("Model #5.apply");
  });
});
