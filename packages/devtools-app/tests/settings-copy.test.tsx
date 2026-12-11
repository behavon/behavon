import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsModal } from "../src/SettingsModal.js";
import {
  DEFAULT_MCP_PEER_SETTINGS,
  DEFAULT_APP_SETTINGS,
  DEFAULT_UI_PEER_SETTINGS,
  buildConnectSnippet,
  buildCounterpartPeerSnippet,
  buildMcpClientConfigJson,
  type AppSettings,
  type RuntimeAppState,
  type RuntimePeerStatus,
} from "../src/settings.js";
import * as tauriBridge from "../src/tauri-bridge.js";

/**
 * BUG-094 (desktop) and REVIEW-067. The cases click the real copy buttons of SettingsModal in jsdom.
 * jsdom has neither navigator.clipboard nor document.execCommand, so both are installed per case and
 * removed afterwards. They show which path ran, what stayed in the DOM and what the modal displayed;
 * they do not show what a Tauri WebView allows or pastes.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UI_TOKEN = "ui-secret-token-aaaa";
const MCP_TOKEN = "mcp-secret-token-bbbb";
const UI_PEER_TOKEN = "peer-ui-secret-cccc";
const MCP_PEER_TOKEN = "peer-mcp-secret-dddd";
const SECRETS = [UI_TOKEN, MCP_TOKEN, UI_PEER_TOKEN, MCP_PEER_TOKEN, "pair-secret"];

const settings: AppSettings = {
  ...DEFAULT_APP_SETTINGS,
  uiEnabled: true,
  mcpEnabled: true,
  uiPort: 9229,
  mcpPort: 9228,
  uiToken: UI_TOKEN,
  mcpToken: MCP_TOKEN,
  uiPeer: { ...DEFAULT_UI_PEER_SETTINGS, mode: "host-listen", listenPort: 9231, peerToken: UI_PEER_TOKEN },
  mcpPeer: { ...DEFAULT_MCP_PEER_SETTINGS, mode: "host-listen", listenPort: 9230, peerToken: MCP_PEER_TOKEN },
  blockAfterDelayedFailures: 3,
  blockAfterPermanentFailures: 1,
};

function makeState(lastError: string | null = null): RuntimeAppState {
  return {
    settings,
    uiSidecarReady: true,
    mcpSidecarReady: true,
    activeUiHttpUrl: "http://127.0.0.1:9229",
    activeUiBridgeUrl: `ws://127.0.0.1:9229/?token=${UI_TOKEN}`,
    activeMcpHttpUrl: "http://127.0.0.1:9228/mcp",
    activeMcpBridgeUrl: `ws://127.0.0.1:9228/?token=${MCP_TOKEN}`,
    lastError,
    startupPhase: "ready",
  };
}

const peerStatus: RuntimePeerStatus = {
  ui: { mode: "host-listen", state: "listening", nodeId: "node-ui", listenPort: 9231, connectedPeerCount: 0, remoteSessionCount: 0 },
  mcp: { mode: "host-listen", state: "listening", nodeId: "node-mcp", listenPort: 9230, connectedPeerCount: 0, remoteSessionCount: 0 },
};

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
  readonly selection: readonly [number | null, number | null];
}

let savedClipboard: SavedDescriptor;
let savedExecCommand: SavedDescriptor;
let outside: HTMLTextAreaElement;
let selected: HTMLTextAreaElement[];
let execCalls: FallbackObservation[];
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null;
let pairingOffers: number;

type FallbackMode = "success" | "returns-false" | "missing" | "copy-throws";
let fallbackMode: FallbackMode;

function installExecCommand(mode: FallbackMode): void {
  fallbackMode = mode;
  if (mode === "missing") {
    restoreOwnProperty(document, "execCommand", savedExecCommand);
    return;
  }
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
        selection: [node?.selectionStart ?? null, node?.selectionEnd ?? null],
      });
      if (fallbackMode === "copy-throws") throw new Error("execCommand threw");
      return fallbackMode === "success";
    },
  });
}

function installClipboardValue(value: unknown): void {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value });
}

function installThrowingClipboardAccessor(): void {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    get() {
      throw new Error("clipboard accessor refused");
    },
  });
}

interface Deferred {
  readonly promise: Promise<void>;
  resolve(): void;
  reject(error: Error): void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function renderModal(lastError: string | null = null): Promise<void> {
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <SettingsModal runtimeState={makeState(lastError)} peerStatus={peerStatus} onApply={vi.fn()} onClose={vi.fn()} />,
    );
  });
}

async function unmountModal(): Promise<void> {
  if (root === null) return;
  const current = root;
  root = null;
  await act(async () => {
    current.unmount();
  });
}

async function click(el: HTMLElement | null | undefined): Promise<void> {
  expect(el).toBeTruthy();
  await act(async () => {
    el!.click();
  });
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

function byTestId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return container.querySelector<T>(`[data-testid='${id}']`);
}

type CopyTarget = "connect" | "mcp" | "peer-ui" | "peer-mcp" | "pair-ui" | "pair-mcp";

/** Finds a copy button by where it sits, so the same lookup works before and after the change. */
function copyButton(target: CopyTarget): HTMLButtonElement | null {
  if (target === "connect" || target === "mcp" || target === "peer-ui" || target === "peer-mcp") {
    const preId =
      target === "connect" ? "connect-snippet" : target === "mcp" ? "mcp-snippet" : `peer-snippet-${target.slice(5)}`;
    return byTestId(preId)?.closest(".dt-snippet-block")?.querySelector<HTMLButtonElement>(".dt-snippet-header button") ?? null;
  }
  const row = byTestId(`pairing-uri-${target.slice(5)}`)?.nextElementSibling;
  return row?.querySelector<HTMLButtonElement>("button") ?? null;
}

async function openRemoteTab(): Promise<void> {
  await click(byTestId("settings-tab-remote"));
}

async function startPairing(kind: "ui" | "mcp"): Promise<string> {
  await click(byTestId(`start-pairing-${kind}`));
  const uri = byTestId(`pairing-uri-${kind}`)?.textContent ?? "";
  expect(uri).toContain("behavon-peer-pair:");
  return uri;
}

function expectNothingLeftBehind(): void {
  for (const node of selected) expect(node.isConnected).toBe(false);
  expect(Array.from(document.querySelectorAll("textarea"))).toEqual([outside]);
  expect(outside.value).toBe("outside note");
  expect([outside.selectionStart, outside.selectionEnd]).toEqual([1, 4]);
}

function statusText(): string {
  return byTestId("copy-status")?.textContent ?? "";
}

function expectNoSecretIn(text: string): void {
  for (const secret of SECRETS) expect(text).not.toContain(secret);
}

beforeEach(() => {
  savedClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  savedExecCommand = Object.getOwnPropertyDescriptor(document, "execCommand");
  selected = [];
  execCalls = [];
  pairingOffers = 0;
  root = null;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const originalSelect = HTMLTextAreaElement.prototype.select;
  vi.spyOn(HTMLTextAreaElement.prototype, "select").mockImplementation(function (this: HTMLTextAreaElement) {
    selected.push(this);
    originalSelect.call(this);
  });
  vi.spyOn(tauriBridge, "peerPairing").mockImplementation(async (kind, action) => {
    if (action === "start") {
      pairingOffers += 1;
      return { pairingUri: `behavon-peer-pair:?url=ws://host/${kind}&s=pair-secret-${pairingOffers}` };
    }
    return {};
  });
  outside = document.createElement("textarea");
  outside.value = "outside note";
  document.body.appendChild(outside);
  outside.setSelectionRange(1, 4);
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(async () => {
  await unmountModal();
  container.remove();
  outside.remove();
  for (const node of selected) node.remove();
  restoreOwnProperty(navigator, "clipboard", savedClipboard);
  restoreOwnProperty(document, "execCommand", savedExecCommand);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("SettingsModal copy fallback cleanup (BUG-094, desktop)", () => {
  it("leaves the globals as jsdom ships them between cases", () => {
    expect(Object.getOwnPropertyDescriptor(navigator, "clipboard")).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(document, "execCommand")).toBeUndefined();
  });

  it.each<{ readonly target: CopyTarget; readonly text: () => string }>([
    { target: "connect", text: () => buildConnectSnippet(settings) },
    { target: "mcp", text: () => buildMcpClientConfigJson(settings) },
    { target: "peer-ui", text: () => buildCounterpartPeerSnippet("ui", settings.uiPeer) },
    { target: "peer-mcp", text: () => buildCounterpartPeerSnippet("mcp", settings.mcpPeer) },
    { target: "pair-ui", text: () => "behavon-peer-pair:?url=ws://host/ui&s=pair-secret-1" },
    { target: "pair-mcp", text: () => "behavon-peer-pair:?url=ws://host/mcp&s=pair-secret-1" },
  ])("$target: copies its own text through a connected, fully selected textarea and removes it", async ({ target, text }) => {
    installExecCommand("success");
    await renderModal();
    if (target !== "connect" && target !== "mcp") await openRemoteTab();
    if (target === "pair-ui") await startPairing("ui");
    if (target === "pair-mcp") await startPairing("mcp");

    await click(copyButton(target));

    expect(execCalls).toHaveLength(1);
    const call = execCalls[0]!;
    expect(call.command).toBe("copy");
    expect(call.connected).toBe(true);
    expect(call.value).toBe(text());
    expect(call.selection).toEqual([0, text().length]);
    expect(copyButton(target)!.textContent).toBe("Copied");
    expectNothingLeftBehind();
  });

  it("removes the textarea when execCommand returns false or does not exist (control)", async () => {
    installExecCommand("returns-false");
    await renderModal();
    await click(copyButton("connect"));
    expect(execCalls).toHaveLength(1);
    expectNothingLeftBehind();

    installExecCommand("missing");
    await click(copyButton("mcp"));
    expect(execCalls).toHaveLength(1);
    expect(selected).toHaveLength(2);
    expectNothingLeftBehind();
  });

  it("removes the textarea when execCommand throws, over repeated attempts", async () => {
    installExecCommand("copy-throws");
    await renderModal();
    for (let round = 0; round < 3; round += 1) {
      await click(copyButton("connect"));
      await advance(5000);
      expect(execCalls).toHaveLength(round + 1);
      expectNothingLeftBehind();
    }
  });

  it("removes the textarea and does not call copy when select throws", async () => {
    installExecCommand("success");
    vi.mocked(HTMLTextAreaElement.prototype.select).mockImplementation(function (this: HTMLTextAreaElement) {
      selected.push(this);
      throw new Error("select threw");
    });
    await renderModal();
    await click(copyButton("mcp"));
    expect(selected).toHaveLength(1);
    expect(execCalls).toHaveLength(0);
    expectNothingLeftBehind();
  });

  it("falls back when reading navigator.clipboard throws", async () => {
    installThrowingClipboardAccessor();
    installExecCommand("success");
    await renderModal();
    await click(copyButton("connect"));
    expect(execCalls).toHaveLength(1);
    expect(copyButton("connect")!.textContent).toBe("Copied");
    expectNothingLeftBehind();
  });

  it.each<{ readonly name: string; readonly clipboard: () => unknown; readonly writeCalls: number }>([
    { name: "has no writeText", clipboard: () => ({}), writeCalls: 0 },
    {
      name: "throws synchronously",
      clipboard: () => ({
        writeText: vi.fn(() => {
          throw new Error("writeText threw");
        }),
      }),
      writeCalls: 1,
    },
    { name: "rejects", clipboard: () => ({ writeText: vi.fn().mockRejectedValue(new Error("NotAllowedError")) }), writeCalls: 1 },
  ])("falls back when navigator.clipboard $name", async ({ clipboard, writeCalls }) => {
    const value = clipboard() as { writeText?: ReturnType<typeof vi.fn> };
    installClipboardValue(value);
    installExecCommand("success");
    await renderModal();
    await click(copyButton("connect"));
    expect(value.writeText?.mock.calls.length ?? 0).toBe(writeCalls);
    expect(execCalls).toHaveLength(1);
    expect(copyButton("connect")!.textContent).toBe("Copied");
    expectNothingLeftBehind();
  });

  it("uses writeText once and skips the fallback when it succeeds (control)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    installClipboardValue({ writeText });
    installExecCommand("success");
    await renderModal();
    await click(copyButton("connect"));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(buildConnectSnippet(settings));
    expect(execCalls).toHaveLength(0);
    expect(selected).toHaveLength(0);
    expect(copyButton("connect")!.textContent).toBe("Copied");
  });

  it("gives focus back to the clicked button when select() moves it (simulated; jsdom's select() does not focus)", async () => {
    installExecCommand("success");
    const originalFocus = HTMLElement.prototype.focus;
    vi.mocked(HTMLTextAreaElement.prototype.select).mockImplementation(function (this: HTMLTextAreaElement) {
      selected.push(this);
      originalFocus.call(this);
    });
    await renderModal();
    const button = copyButton("connect")!;
    button.focus();
    await click(button);
    expect(execCalls).toHaveLength(1);
    expect(document.activeElement).toBe(button);
  });
});

describe("SettingsModal copy feedback (REVIEW-067)", () => {
  it("shows Copied for 1500 ms and announces it (control)", async () => {
    installExecCommand("success");
    await renderModal();
    expect(copyButton("connect")!.textContent).toBe("Copy");
    await click(copyButton("connect"));
    expect(copyButton("connect")!.textContent).toBe("Copied");
    expect(statusText()).toBe("Copied to the clipboard.");
    await advance(1499);
    expect(copyButton("connect")!.textContent).toBe("Copied");
    expect(statusText()).toBe("Copied to the clipboard.");
    await advance(1);
    expect(copyButton("connect")!.textContent).toBe("Copy");
    expect(statusText()).toBe("");
  });

  it("shows a failure on the button and in a status line, without the copied text, and allows a retry", async () => {
    installExecCommand("copy-throws");
    await renderModal("Sidecar failed to start");
    const status = byTestId("copy-status");
    expect(status).not.toBeNull();
    expect(status!.getAttribute("role")).toBe("status");
    expect(statusText()).toBe("");

    await click(copyButton("connect"));

    expect(copyButton("connect")!.textContent).toBe("Copy failed");
    expect(copyButton("mcp")!.textContent).toBe("Copy");
    expect(statusText()).toMatch(/copy failed/i);
    expectNoSecretIn(statusText());
    // The save/validation error keeps its own place.
    const alert = container.querySelector("[role='alert']");
    expect(alert?.textContent).toBe("Sidecar failed to start");

    installExecCommand("success");
    await click(copyButton("connect"));
    expect(copyButton("connect")!.textContent).toBe("Copied");
    expect(statusText()).not.toMatch(/failed/i);
    expect(alert?.isConnected).toBe(true);
    expect(container.querySelector("[role='alert']")?.textContent).toBe("Sidecar failed to start");
  });

  it("replaces Copied with the failure when the same button fails right after", async () => {
    installExecCommand("success");
    await renderModal();
    await click(copyButton("connect"));
    expect(copyButton("connect")!.textContent).toBe("Copied");

    await advance(500);
    installExecCommand("returns-false");
    await click(copyButton("connect"));
    expect(copyButton("connect")!.textContent).toBe("Copy failed");

    // The 1500 ms timer of the earlier success must not clear the newer failure.
    await advance(1200);
    expect(copyButton("connect")!.textContent).toBe("Copy failed");
    await advance(10_000);
    expect(copyButton("connect")!.textContent).toBe("Copy");
    expect(statusText()).toBe("");
  });

  it("keeps a second Copied on the same button for its own 1500 ms", async () => {
    installExecCommand("success");
    await renderModal();
    await click(copyButton("connect"));
    await advance(1000);
    await click(copyButton("connect"));
    await advance(1000);
    expect(copyButton("connect")!.textContent).toBe("Copied");
    await advance(500);
    expect(copyButton("connect")!.textContent).toBe("Copy");
  });

  it("moves the mark to another button that succeeds, and the earlier timer leaves it alone", async () => {
    installExecCommand("success");
    await renderModal();
    await click(copyButton("connect"));
    await advance(1000);
    await click(copyButton("mcp"));
    expect(copyButton("connect")!.textContent).toBe("Copy");
    expect(copyButton("mcp")!.textContent).toBe("Copied");
    await advance(1000);
    expect(copyButton("mcp")!.textContent).toBe("Copied");
    await advance(500);
    expect(copyButton("mcp")!.textContent).toBe("Copy");
  });

  it("ignores clicks while a copy is still running, then reports that copy only", async () => {
    const first = deferred();
    const writeText = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
    installClipboardValue({ writeText });
    installExecCommand("success");
    await renderModal();

    await click(copyButton("connect"));
    expect(copyButton("connect")!.textContent).toBe("Copying…");
    await click(copyButton("mcp"));
    await click(copyButton("connect"));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(copyButton("mcp")!.textContent).toBe("Copy");

    await act(async () => {
      first.resolve();
    });
    expect(copyButton("connect")!.textContent).toBe("Copied");
    expect(copyButton("mcp")!.textContent).toBe("Copy");
    expect(execCalls).toHaveLength(0);

    // Once it has finished, the next copy runs.
    await click(copyButton("mcp"));
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenLastCalledWith(buildMcpClientConfigJson(settings));
    expect(copyButton("mcp")!.textContent).toBe("Copied");
  });

  it("drops Copied when the token behind the snippet is regenerated", async () => {
    installExecCommand("success");
    await renderModal();
    await click(copyButton("connect"));
    expect(copyButton("connect")!.textContent).toBe("Copied");
    await click(byTestId("regen-ui-token-btn"));
    expect(byTestId("connect-snippet")!.textContent).not.toContain(UI_TOKEN);
    expect(copyButton("connect")!.textContent).toBe("Copy");
    expect(statusText()).toBe("");
  });

  it("does not mark new text as copied when the text changes while the copy is running", async () => {
    const first = deferred();
    installClipboardValue({ writeText: vi.fn().mockReturnValueOnce(first.promise) });
    await renderModal();
    await click(copyButton("connect"));
    await click(byTestId("regen-ui-token-btn"));
    await act(async () => {
      first.resolve();
    });
    expect(copyButton("connect")!.textContent).toBe("Copy");
  });

  it("drops Copied when the tab is left and opened again", async () => {
    installExecCommand("success");
    await renderModal();
    await click(copyButton("connect"));
    await openRemoteTab();
    await click(byTestId("settings-tab-local"));
    expect(copyButton("connect")!.textContent).toBe("Copy");
  });

  it.each(["ui", "mcp"] as const)("%s peer: drops Copied when the peer token is regenerated", async (kind) => {
    installExecCommand("success");
    await renderModal();
    await openRemoteTab();
    await click(copyButton(`peer-${kind}`));
    expect(copyButton(`peer-${kind}`)!.textContent).toBe("Copied");
    await click(byTestId(`regen-peer-token-${kind}`));
    expect(copyButton(`peer-${kind}`)!.textContent).toBe("Copy");
  });

  it.each(["ui", "mcp"] as const)("%s pairing: a reissued offer starts as Copy, and a failure shows on it", async (kind) => {
    installExecCommand("success");
    await renderModal();
    await openRemoteTab();
    const firstUri = await startPairing(kind);
    await click(copyButton(`pair-${kind}`));
    expect(copyButton(`pair-${kind}`)!.textContent).toBe("Copied");

    const cancel = Array.from(byTestId(`peer-pairing-${kind}`)!.querySelectorAll("button")).find(
      (b) => b.textContent === "Cancel",
    );
    await click(cancel);
    const secondUri = await startPairing(kind);
    expect(secondUri).not.toBe(firstUri);
    expect(copyButton(`pair-${kind}`)!.textContent).toBe("Copy");

    installExecCommand("copy-throws");
    await click(copyButton(`pair-${kind}`));
    expect(copyButton(`pair-${kind}`)!.textContent).toBe("Copy failed");
    expect(statusText()).toMatch(/copy failed/i);
    expectNoSecretIn(statusText());
  });

  it("leaves no timer and shows nothing stale when closed during a copy and opened again", async () => {
    const first = deferred();
    installClipboardValue({ writeText: vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined) });
    // The runner's own timeout for this test is already a fake timer here, so compare with the start.
    // Taken after the first render: moving focus into the dialog (REVIEW-147) makes jsdom's own
    // Selection.collapse queue a setTimeout, which is not the modal's.
    await renderModal();
    const timersAtStart = vi.getTimerCount();
    await click(copyButton("connect"));
    await unmountModal();
    await act(async () => {
      first.resolve();
    });
    expect(vi.getTimerCount()).toBe(timersAtStart);

    await renderModal();
    const timersAtReopen = vi.getTimerCount();
    expect(copyButton("connect")!.textContent).toBe("Copy");
    expect(statusText()).toBe("");
    await click(copyButton("connect"));
    expect(copyButton("connect")!.textContent).toBe("Copied");
    await unmountModal();
    expect(vi.getTimerCount()).toBe(timersAtReopen);
  });
});
