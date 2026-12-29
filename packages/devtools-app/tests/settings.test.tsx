import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCliArgs } from "../../devtools-ui/src/server/cli.js";
import { SettingsModal } from "../src/SettingsModal.js";
import {
  DEFAULT_MCP_PEER_SETTINGS,
  DEFAULT_APP_SETTINGS,
  DEFAULT_UI_PEER_SETTINGS,
  buildConnectSnippet,
  buildCounterpartPeerSnippet,
  buildMcpClientConfigJson,
  validateSettings,
  type AppSettings,
  type RuntimeAppState,
  type RuntimePeerStatus,
} from "../src/settings.js";
import * as pairingBridge from "../src/tauri-bridge.js";

function makeSettings(overrides?: Partial<AppSettings>): AppSettings {
  return {
    ...DEFAULT_APP_SETTINGS,
    uiEnabled: true,
    mcpEnabled: true,
    uiPort: 9229,
    mcpPort: 9228,
    uiToken: "ui-token-1234",
    mcpToken: "mcp-token-5678",
    uiPeer: DEFAULT_UI_PEER_SETTINGS,
    mcpPeer: DEFAULT_MCP_PEER_SETTINGS,
    blockAfterDelayedFailures: 3,
    blockAfterPermanentFailures: 1,
    ...overrides,
  };
}

describe("Behavon DevTools App settings, snippets, and DesktopApp modes", () => {
  it("validates independent UI/MCP settings and port/token constraints", () => {
    const valid = makeSettings();
    expect(validateSettings(valid)).toBeNull();
    expect(validateSettings(makeSettings({ uiPort: 9228 }))).toMatch(/different/i);
    expect(validateSettings(makeSettings({ uiPort: 0 }))).toMatch(/1 and 65535/);
    expect(validateSettings(makeSettings({ mcpPort: 0 }))).toMatch(/1 and 65535/);
    expect(validateSettings(makeSettings({ uiToken: "short" }))).toMatch(/UI token/i);
    // FEAT-025: a listener may wait for pairing without a token; a connecting peer may not.
    const listen = { ...DEFAULT_UI_PEER_SETTINGS, mode: "host-listen" as const, peerToken: "" };
    expect(validateSettings(makeSettings({ uiPeer: listen }))).toBeNull();
    expect(validateSettings(makeSettings({ uiPeer: { ...listen, peerToken: "short" } }))).toMatch(/at least 8/);
    expect(
      validateSettings(
        makeSettings({ uiPeer: { ...listen, mode: "consumer-connect", remoteUrl: "ws://10.0.0.2:9231/peer" } }),
      ),
    ).toMatch(/at least 8/);
    expect(validateSettings(makeSettings({ mcpToken: "short" }))).toMatch(/MCP token/i);

    // E3: same port allowed when UI is disabled
    expect(validateSettings(makeSettings({ uiEnabled: false, uiPort: 9228, mcpPort: 9228 }))).toBeNull();
    // E4: both disabled passes even without tokens
    expect(validateSettings(makeSettings({ uiEnabled: false, mcpEnabled: false, uiToken: "", mcpToken: "" }))).toBeNull();

    // E28: 4-port active collision matrix (UI peer listen port vs MCP port & MCP peer listen port)
    expect(
      validateSettings(
        makeSettings({
          uiPeer: {
            ...DEFAULT_UI_PEER_SETTINGS,
            mode: "host-listen",
            listenPort: 9228,
            peerToken: "peer-token-1234",
          },
        }),
      ),
    ).toMatch(/must be different/i);

    expect(
      validateSettings(
        makeSettings({
          uiPeer: {
            ...DEFAULT_UI_PEER_SETTINGS,
            mode: "host-listen",
            listenPort: 9231,
            peerToken: "peer-token-1234",
          },
          mcpPeer: {
            ...DEFAULT_MCP_PEER_SETTINGS,
            mode: "host-listen",
            listenPort: 9231,
            peerToken: "peer-token-5678",
          },
        }),
      ),
    ).toMatch(/must be different/i);

    expect(
      validateSettings(
        makeSettings({
          uiPeer: {
            ...DEFAULT_UI_PEER_SETTINGS,
            mode: "consumer-connect",
            remoteUrl: "https://invalid.example.com",
            peerToken: "peer-token-1234",
          },
        }),
      ),
    ).toMatch(/ws:\/\//i);
  });

  it("generates fixed Streamable HTTP MCP config JSON and separate UI/MCP bridge snippets (BUG-048)", () => {
    const settings = makeSettings({
      uiPort: 9330,
      mcpPort: 9328,
      uiToken: "my-ui-secret-token",
      mcpToken: "my-mcp-secret-token",
    });

    const json = buildMcpClientConfigJson(settings);
    const parsed = JSON.parse(json) as {
      mcpServers: {
        "behavon-devtools": {
          type: string;
          url: string;
          headers: { Authorization: string };
        };
      };
    };
    expect(parsed.mcpServers["behavon-devtools"]).toEqual({
      type: "http",
      url: "http://127.0.0.1:9328/mcp",
      headers: {
        Authorization: "Bearer my-mcp-secret-token",
      },
    });
    expect(json).not.toContain("command");

    const bothSnippet = buildConnectSnippet(settings);
    expect(bothSnippet).toContain("ws://127.0.0.1:9330/?token=my-ui-secret-token");
    expect(bothSnippet).toContain("ws://127.0.0.1:9328/?token=my-mcp-secret-token");

    const mcpOnlySnippet = buildConnectSnippet(makeSettings({ uiEnabled: false, mcpPort: 9328, mcpToken: "only-mcp-token" }));
    expect(mcpOnlySnippet).not.toContain("uiHostUrl");
    expect(mcpOnlySnippet).toContain("ws://127.0.0.1:9328/?token=only-mcp-token");
  });

  it("renders SettingsModal, regenerates tokens independently, and invokes onApply", async () => {
    const state: RuntimeAppState = {
      settings: makeSettings({
        uiToken: "initial-ui-token",
        mcpToken: "initial-mcp-token",
        projectRoots: { "http://localhost:5173": "/project" },
      }),
      uiSidecarReady: true,
      mcpSidecarReady: true,
      activeUiHttpUrl: "http://127.0.0.1:9229",
      activeUiBridgeUrl: "ws://127.0.0.1:9229/?token=initial-ui-token",
      activeMcpHttpUrl: "http://127.0.0.1:9228/mcp",
      activeMcpBridgeUrl: "ws://127.0.0.1:9228/?token=initial-mcp-token",
      lastError: null,
      startupPhase: "ready",
    };

    const onApply = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<SettingsModal runtimeState={state} onApply={onApply} onClose={onClose} />);
      });

      expect(container.querySelector("[data-testid='connect-snippet']")?.textContent).toContain("initial-ui-token");
      expect(container.querySelector("[data-testid='mcp-snippet']")?.textContent).toContain("http://127.0.0.1:9228/mcp");
      expect(container.querySelector("[data-testid='mcp-snippet']")?.textContent).toContain("Bearer initial-mcp-token");

      // Regenerate MCP token only -> UI token must remain untouched (E5)
      const editor = container.querySelector("select")!;
      expect(editor.value).toBe("vscode");
      await act(async () => {
        editor.value = "cursor";
        editor.dispatchEvent(new Event("change", { bubbles: true }));
        Array.from(container.querySelectorAll("button")).find((button) =>
          button.textContent === "Forget project folder"
        )!.click();
      });
      const regenMcpBtn = container.querySelector<HTMLButtonElement>("[data-testid='regen-mcp-token-btn']");
      expect(regenMcpBtn).not.toBeNull();
      await act(async () => {
        regenMcpBtn!.click();
      });

      const saveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Save & Apply"),
      );
      expect(saveBtn).toBeDefined();

      await act(async () => {
        saveBtn!.click();
      });
      expect(onApply).toHaveBeenCalledTimes(1);
      const applied = onApply.mock.calls[0]?.[0] as AppSettings;
      expect(applied.editor).toBe("cursor");
      expect(applied.projectRoots).toEqual({});
      expect(applied.uiToken).toBe("initial-ui-token");
      expect(applied.mcpToken).not.toBe("initial-mcp-token");
      expect(applied.mcpToken.length).toBeGreaterThanOrEqual(8);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("BUG-244: validates both block count boundaries before IPC", () => {
    for (const field of ["blockAfterDelayedFailures", "blockAfterPermanentFailures"] as const) {
      for (const count of [1, 1_000_000]) {
        expect(validateSettings(makeSettings({ [field]: count }))).toBeNull();
      }
      for (const count of [1_000_001, 4_294_967_296, 0, 1.5]) {
        expect(validateSettings(makeSettings({ [field]: count }))).toMatch(/1.*1,000,000/);
      }
    }
  });

  it("FEAT-047: the settings window sets both block counts, which must be at least 1", async () => {
    expect(validateSettings(makeSettings({ blockAfterDelayedFailures: 0 }))).toMatch(/Block counts/);
    expect(validateSettings(makeSettings({ blockAfterPermanentFailures: 1.5 }))).toMatch(/Block counts/);
    const state: RuntimeAppState = {
      settings: makeSettings(),
      uiSidecarReady: true,
      mcpSidecarReady: true,
      activeUiHttpUrl: null,
      activeUiBridgeUrl: null,
      activeMcpHttpUrl: null,
      activeMcpBridgeUrl: null,
      lastError: null,
      startupPhase: "ready",
    };
    const onApply = vi.fn().mockResolvedValue(undefined);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    try {
      await act(async () => {
        root.render(<SettingsModal runtimeState={state} onApply={onApply} onClose={vi.fn()} />);
      });
      const delayed = container.querySelector<HTMLInputElement>("input[aria-label='Block After Delayed Failures']")!;
      const permanent = container.querySelector<HTMLInputElement>("input[aria-label='Block After Permanent Failures']")!;
      expect(delayed.value).toBe("3");
      expect(permanent.value).toBe("1");
      const applyButton = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Save & Apply"))!;
      await act(async () => {
        setter?.call(delayed, "4294967296");
        delayed.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { applyButton.click(); });
      expect(onApply).not.toHaveBeenCalled();
      expect(container.textContent).toContain("Block counts must be integers between 1 and 1,000,000.");
      await act(async () => {
        setter?.call(delayed, "5");
        delayed.dispatchEvent(new Event("input", { bubbles: true }));
        setter?.call(permanent, "2");
        permanent.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const saveBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Save & Apply"));
      await act(async () => {
        saveBtn!.click();
      });
      const applied = onApply.mock.calls[0]?.[0] as AppSettings;
      expect(applied.blockAfterDelayedFailures).toBe(5);
      expect(applied.blockAfterPermanentFailures).toBe(2);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("BUG-049 & E24: DesktopApp omits 404 deepLinkBaseUrl in local mode and renders MCP-only screen without polling UI API", async () => {
    const tauriBridge = await import("../src/tauri-bridge.js");
    const getStateSpy = vi.spyOn(tauriBridge, "getRuntimeAppState").mockResolvedValue({
      settings: makeSettings({ uiEnabled: false, mcpEnabled: true, mcpPort: 9228, mcpToken: "mcp-only-token-1" }),
      uiSidecarReady: false,
      mcpSidecarReady: true,
      activeUiHttpUrl: null,
      activeUiBridgeUrl: null,
      activeMcpHttpUrl: "http://127.0.0.1:9228/mcp",
      activeMcpBridgeUrl: "ws://127.0.0.1:9228/?token=mcp-only-token-1",
      lastError: null,
      startupPhase: "ready",
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { DesktopApp } = await import("../src/DesktopApp.js");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<DesktopApp />);
      });
      // Wait for getRuntimeAppState promise to flush
      await act(async () => {
        await Promise.resolve();
      });

      expect(container.querySelector("[data-testid='headless-desktop-view']")).not.toBeNull();
      expect(container.querySelector("[data-testid='mcp-only-config']")?.textContent).toContain(
        "http://127.0.0.1:9228/mcp",
      );
      expect(container.querySelectorAll("[data-testid='open-settings-btn']")).toHaveLength(1);
      // Exactly one Settings button: the inspector shell (which has its own) is no longer mounted.
      // InspectorAppModel was unmounted when uiEnabled=false, so no /api/sessions polling loop remains
      expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining("/api/query"), expect.anything());
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      getStateSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("renders SettingsModal Remote Peer (PQC v2) tab with 2-step selector, counterpart CLI snippet, status badge, and disabled card when sidecar is off", async () => {
    const state: RuntimeAppState = {
      settings: makeSettings({
        uiEnabled: true,
        mcpEnabled: false,
        uiPeer: {
          ...DEFAULT_UI_PEER_SETTINGS,
          mode: "host-listen",
          listenPort: 9231,
          peerToken: "peer-ui-secret-99",
          label: "machine-a",
        },
      }),
      uiSidecarReady: true,
      mcpSidecarReady: false,
      activeUiHttpUrl: "http://127.0.0.1:9229",
      activeUiBridgeUrl: "ws://127.0.0.1:9229/?token=ui-token-1234",
      activeMcpHttpUrl: null,
      activeMcpBridgeUrl: null,
      lastError: null,
      startupPhase: "ready",
    };

    const onApply = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <SettingsModal
            runtimeState={state}
            peerStatus={{
              ui: {
                mode: "host-listen",
                state: "listening",
                nodeId: "node-a",
                listenPort: 9231,
                connectedPeerCount: 0,
                remoteSessionCount: 0,
              },
              mcp: null,
            }}
            onApply={onApply}
            onClose={onClose}
          />,
        );
      });

      const remoteTab = container.querySelector<HTMLButtonElement>("[data-testid='settings-tab-remote']");
      expect(remoteTab).not.toBeNull();
      await act(async () => {
        remoteTab!.click();
      });

      const roleRadios = Array.from(container.querySelectorAll<HTMLInputElement>("input[name='peer-role-ui']"));
      const dirRadios = Array.from(container.querySelectorAll<HTMLInputElement>("input[name='peer-dir-ui']"));
      expect(roleRadios.map((r) => r.checked)).toEqual([false, true, false]);
      expect(dirRadios.map((r) => r.checked)).toEqual([true, false]);
      expect(container.querySelectorAll("input[name='peer-role-mcp'], input[name='peer-dir-mcp']")).toHaveLength(0);

      expect(container.querySelector("[data-testid='peer-status-ui']")?.textContent).toContain("Listening :9231");
      expect(container.querySelector("[data-testid='peer-snippet-ui']")?.textContent).toContain(
        "npx behavon-devtools-ui --peer-role consumer --peer-connect ws://<this-host>:9231/peer --peer-token=peer-ui-secret-99",
      );
      expect(container.querySelector("[data-testid='peer-disabled-hint-mcp']")).not.toBeNull();
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it.each(["--abcdef1234", "-abc.def12", "plain-token-1234"])(
    "BUG-235: counterpart CLI snippet is accepted for the peer token %s",
    (peerToken) => {
      const peer = { ...DEFAULT_UI_PEER_SETTINGS, mode: "host-listen", peerToken } as const;
      const uiCommand = buildCounterpartPeerSnippet("ui", peer).split("\n").at(-1)!;
      const parsed = parseCliArgs(uiCommand.split(" ").slice(2), {});
      expect(parsed.peerInput).toMatchObject({
        role: "consumer",
        connect: "ws://<this-host>:9231/peer",
        token: peerToken,
      });

      // The MCP CLI does not export its parser, which reads "--opt=value" the same way.
      const mcpCommand = buildCounterpartPeerSnippet("mcp", peer).split("\n").at(-1)!;
      expect(mcpCommand).toBe(uiCommand.replace("behavon-devtools-ui", "behavon-devtools-mcp"));
      expect(mcpCommand.endsWith(` --peer-token=${peerToken}`)).toBe(true);
    },
  );

  it("REVIEW-100 & BUG-112: emits relative ?tab=... deep links in DesktopApp when uiEnabled=true (even on http://localhost:1420) and syncs paired peerToken into runtimeState", async () => {
    const tauriBridge = await import("../src/tauri-bridge.js");
    const getStateSpy = vi.spyOn(tauriBridge, "getRuntimeAppState").mockResolvedValue({
      settings: makeSettings({
        uiEnabled: true,
        mcpEnabled: false,
        uiPeer: {
          ...DEFAULT_UI_PEER_SETTINGS,
          mode: "consumer-connect",
          remoteUrl: "ws://127.0.0.1:9231/peer",
          peerToken: "initial-peer-token",
        },
      }),
      uiSidecarReady: true,
      mcpSidecarReady: false,
      activeUiHttpUrl: "http://127.0.0.1:9229",
      activeUiBridgeUrl: "ws://127.0.0.1:9229/?token=ui-token-1234",
      activeMcpHttpUrl: null,
      activeMcpBridgeUrl: null,
      lastError: null,
      startupPhase: "ready",
    });
    const getPeerSpy = vi.spyOn(tauriBridge, "getRuntimePeerStatus").mockResolvedValue({
      ui: {
        mode: "consumer-connect",
        state: "connecting",
        nodeId: "node-b",
        connectedPeerCount: 0,
        remoteSessionCount: 0,
      },
      mcp: null,
      uiSidecarReady: true,
      mcpSidecarReady: false,
    });
    const pairSpy = vi.spyOn(tauriBridge, "peerPairing").mockResolvedValue({
      sas: "123 456",
      peerToken: "persisted-paired-token-9999",
      remoteUrl: "ws://10.0.0.9:9231/peer",
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, bridgeUrls: [], activeSessionId: null, sessions: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextSpy },
      configurable: true,
    });

    const { DesktopApp } = await import("../src/DesktopApp.js");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<DesktopApp />);
      });
      await act(async () => {
        await Promise.resolve();
      });

      // Open Command Palette -> click Copy Deep Link URL -> must be relative `?tab=inspector`, NOT `http://localhost...`
      const cmdBtn = container.querySelector<HTMLButtonElement>("[data-testid='command-palette-btn']");
      expect(cmdBtn).not.toBeNull();
      await act(async () => {
        cmdBtn!.click();
      });
      const copyDeepLinkItem = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Copy Deep Link URL"),
      );
      expect(copyDeepLinkItem).toBeDefined();
      await act(async () => {
        copyDeepLinkItem!.click();
      });
      expect(writeTextSpy).toHaveBeenCalledTimes(1);
      const copiedUrl = String(writeTextSpy.mock.calls[0]?.[0] ?? "");
      expect(copiedUrl.startsWith("?")).toBe(true);
      expect(copiedUrl).not.toContain("http://");

      // Open Settings -> Remote Peer -> Pair -> Close without clicking Save -> Reopen Settings -> paired token is preserved in runtimeState!
      const openSettingsBtn = container.querySelector<HTMLButtonElement>("[data-testid='open-settings-btn']")!;
      await act(async () => {
        openSettingsBtn.click();
      });
      const remoteTab = container.querySelector<HTMLButtonElement>("[data-testid='settings-tab-remote']")!;
      await act(async () => {
        remoteTab.click();
      });
      const pairInput = container.querySelector<HTMLInputElement>("input[aria-label='UI Peer (PQC v2) Pairing URI']")!;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      await act(async () => {
        setter?.call(pairInput, "behavon-peer-pair:?url=ws%3A%2F%2F10.0.0.9%3A9231%2Fpeer&secret=abc&exp=999");
        pairInput.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const pairBtn = container.querySelector<HTMLButtonElement>("[data-testid='accept-pairing-ui']")!;
      await act(async () => {
        pairBtn.click();
      });
      expect(pairSpy).toHaveBeenCalledTimes(1);

      // Close modal without clicking Save & Apply
      const closeBtn = Array.from(container.querySelectorAll(".dt-modal-header button")).find(
        (b) => b.textContent === "Close",
      ) as HTMLButtonElement;
      await act(async () => {
        closeBtn.click();
      });

      // Reopen modal -> UI Peer Token input still holds persisted-paired-token-9999!
      await act(async () => {
        openSettingsBtn.click();
      });
      const remoteTab2 = container.querySelector<HTMLButtonElement>("[data-testid='settings-tab-remote']")!;
      await act(async () => {
        remoteTab2.click();
      });
      const tokenInput = container.querySelector<HTMLInputElement>("input[aria-label='UI Peer (PQC v2) Token']")!;
      expect(tokenInput.value).toBe("persisted-paired-token-9999");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      getStateSpy.mockRestore();
      getPeerSpy.mockRestore();
      pairSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });
});

describe("DesktopApp background startup (REVIEW-160)", () => {
  it("shows Starting while the sidecars start, disables Save, and lets the Inspector read once ready", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const tauriBridge = await import("../src/tauri-bridge.js");
    const settings = makeSettings({ mcpEnabled: false });
    const starting: RuntimeAppState = {
      startupPhase: "starting",
      settings,
      uiSidecarReady: false,
      mcpSidecarReady: false,
      activeUiHttpUrl: null,
      activeUiBridgeUrl: null,
      activeMcpHttpUrl: null,
      activeMcpBridgeUrl: null,
      lastError: null,
    };
    const ready: RuntimeAppState = {
      ...starting,
      startupPhase: "ready",
      uiSidecarReady: true,
      activeUiHttpUrl: "http://127.0.0.1:9229",
      activeUiBridgeUrl: "ws://127.0.0.1:9229/?token=ui-token-1234",
    };
    let current = starting;
    const getStateSpy = vi.spyOn(tauriBridge, "getRuntimeAppState").mockImplementation(async () => current);
    const getPeerSpy = vi.spyOn(tauriBridge, "getRuntimePeerStatus").mockResolvedValue({ ui: null, mcp: null });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ ok: true, bridgeUrls: [], activeSessionId: null, sessions: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const { DesktopApp } = await import("../src/DesktopApp.js");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<DesktopApp />);
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(container.querySelector("[data-testid='startup-pending-status']")?.textContent).toContain("Starting");
      expect(container.querySelector("[data-testid='runtime-error-banner']")).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();

      await act(async () => {
        container.querySelector<HTMLButtonElement>("[data-testid='open-settings-btn']")!.click();
      });
      const saveBtn = () =>
        Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
          b.textContent?.includes("Save & Apply"),
        );
      expect(saveBtn()?.disabled).toBe(true);
      expect(container.querySelector("[data-testid='save-disabled-starting']")).not.toBeNull();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(container.querySelector("[data-testid='startup-pending-view']")).not.toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();

      current = ready;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(container.querySelector("[data-testid='startup-pending-view']")).toBeNull();
      expect(saveBtn()?.disabled).toBe(false);
      expect(container.querySelector("[data-testid='save-disabled-starting']")).toBeNull();
      expect(fetchSpy).toHaveBeenCalled();
      expect(getStateSpy.mock.calls.length).toBeGreaterThanOrEqual(3);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      getStateSpy.mockRestore();
      getPeerSpy.mockRestore();
      fetchSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("REVIEW-125: shows the stopped-sidecar banner and lets the Inspector read again when readiness changes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const tauriBridge = await import("../src/tauri-bridge.js");
    const settings = makeSettings({ mcpEnabled: false });
    const ready: RuntimeAppState = {
      startupPhase: "ready",
      settings,
      uiSidecarReady: true,
      mcpSidecarReady: false,
      activeUiHttpUrl: "http://127.0.0.1:9229",
      activeUiBridgeUrl: "ws://127.0.0.1:9229/?token=ui-token-1234",
      activeMcpHttpUrl: null,
      activeMcpBridgeUrl: null,
      lastError: null,
    };
    const stopped: RuntimeAppState = {
      ...ready,
      uiSidecarReady: false,
      activeUiHttpUrl: null,
      activeUiBridgeUrl: null,
      lastError: "The local UI server stopped unexpectedly. Save in Settings to start it again.",
    };
    let current = ready;
    let peer: { ui: null; mcp: null; uiSidecarReady: boolean } = { ui: null, mcp: null, uiSidecarReady: true };
    const getStateSpy = vi.spyOn(tauriBridge, "getRuntimeAppState").mockImplementation(async () => current);
    const getPeerSpy = vi.spyOn(tauriBridge, "getRuntimePeerStatus").mockImplementation(async () => peer);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ ok: true, bridgeUrls: [], activeSessionId: null, sessions: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const proxySpy = vi.spyOn(tauriBridge, "createTauriProxyFetch").mockReturnValue(fetch);
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};

    const { DesktopApp } = await import("../src/DesktopApp.js");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<DesktopApp />);
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(container.querySelector("[data-testid='runtime-error-banner']")).toBeNull();
      const fetchesBefore = fetchSpy.mock.calls.length;

      current = stopped;
      peer = { ui: null, mcp: null, uiSidecarReady: false };
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(container.querySelector("[data-testid='runtime-error-banner']")?.textContent).toContain(
        "UI server stopped unexpectedly",
      );
      expect(fetchSpy.mock.calls.length).toBeGreaterThan(fetchesBefore);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
      proxySpy.mockRestore();
      getStateSpy.mockRestore();
      getPeerSpy.mockRestore();
      fetchSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe("SettingsModal pairing completion (BUG-166, BUG-168)", () => {
  const UI_TITLE = "UI Peer (PQC v2)";
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function pairingState(uiPeer: AppSettings["uiPeer"]): RuntimeAppState {
    return {
      settings: makeSettings({ mcpEnabled: false, uiPeer }),
      uiSidecarReady: true,
      mcpSidecarReady: false,
      activeUiHttpUrl: "http://127.0.0.1:9229",
      activeUiBridgeUrl: "ws://127.0.0.1:9229/?token=ui-token-1234",
      activeMcpHttpUrl: null,
      activeMcpBridgeUrl: null,
      lastError: null,
      startupPhase: "ready",
    };
  }

  function uiStatus(mode: AppSettings["uiPeer"]["mode"], pairing?: { state: string; sas?: string }): RuntimePeerStatus {
    return {
      ui: {
        mode,
        state: "listening",
        nodeId: "node-a",
        listenPort: 9231,
        connectedPeerCount: 0,
        remoteSessionCount: 0,
        ...(pairing !== undefined ? { pairing } : {}),
      },
      mcp: null,
    } as RuntimePeerStatus;
  }

  const input = (label: string) =>
    container.querySelector<HTMLInputElement>(`input[aria-label='${UI_TITLE} ${label}']`)!;

  async function click(selector: string): Promise<void> {
    const el = container.querySelector<HTMLElement>(selector);
    expect(el).not.toBeNull();
    await act(async () => {
      el!.click();
    });
  }

  async function type(el: HTMLInputElement, value: string): Promise<void> {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  async function advance(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  const listenPeer = { ...DEFAULT_UI_PEER_SETTINGS, mode: "host-listen" as const, listenPort: 9231, peerToken: "" };

  it("BUG-166: keeps a Label typed while Pair is in flight and replaces only Remote URL and Token", async () => {
    let resolvePair!: (value: unknown) => void;
    vi.spyOn(pairingBridge, "peerPairing").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePair = resolve;
        }),
    );
    const state = pairingState({
      ...DEFAULT_UI_PEER_SETTINGS,
      mode: "consumer-connect",
      remoteUrl: "ws://1.1.1.1:9231/peer",
      peerToken: "old-token-1234",
      label: "",
    });
    await act(async () => {
      root.render(
        <SettingsModal runtimeState={state} peerStatus={uiStatus("consumer-connect")} onApply={vi.fn()} onClose={vi.fn()} />,
      );
    });
    await click("[data-testid='settings-tab-remote']");
    await type(input("Pairing URI"), "behavon-peer-pair:?u=1");
    await click("[data-testid='accept-pairing-ui']");

    expect(input("Label").disabled).toBe(false);
    await type(input("Label"), "typed-during-pairing");
    expect(input("Label").value).toBe("typed-during-pairing");

    await act(async () => {
      resolvePair({ sas: "1 2", peerToken: "new-paired-token-99", remoteUrl: "ws://2.2.2.2:9231/peer" });
    });

    expect(input("Label").value).toBe("typed-during-pairing");
    expect(input("Token").value).toBe("new-paired-token-99");
    expect(input("Remote URL").value).toBe("ws://2.2.2.2:9231/peer");
  });

  it("BUG-166: keeps a Label typed while the listen-side token response is pending", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    let resolveToken!: (value: unknown) => void;
    vi.spyOn(pairingBridge, "peerPairing").mockImplementation((_kind, action) =>
      action === "start"
        ? Promise.resolve({ pairingUri: "behavon-peer-pair:?x=1" })
        : new Promise((resolve) => {
            resolveToken = resolve;
          }),
    );
    vi.spyOn(pairingBridge, "getRuntimePeerStatus").mockResolvedValue(
      uiStatus("host-listen", { state: "paired", sas: "7 7" }),
    );
    await act(async () => {
      root.render(
        <SettingsModal
          runtimeState={pairingState(listenPeer)}
          peerStatus={uiStatus("host-listen")}
          onApply={vi.fn()}
          onClose={vi.fn()}
        />,
      );
    });
    await click("[data-testid='settings-tab-remote']");
    await click("[data-testid='start-pairing-ui']");
    await advance(1000);
    expect(pairingBridge.peerPairing).toHaveBeenCalledWith("ui", "token");

    await type(input("Label"), "typed-during-pairing");
    await act(async () => {
      resolveToken({ peerToken: "listen-paired-token-42" });
    });

    expect(input("Label").value).toBe("typed-during-pairing");
    expect(input("Token").value).toBe("listen-paired-token-42");
  });

  it("BUG-168: polls once a second while the offer is open even when the modal re-renders every 900 ms", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    vi.spyOn(pairingBridge, "peerPairing").mockResolvedValue({ pairingUri: "behavon-peer-pair:?x=1" });
    const statusSpy = vi
      .spyOn(pairingBridge, "getRuntimePeerStatus")
      .mockResolvedValue(uiStatus("host-listen", { state: "waiting" }));
    const state = pairingState(listenPeer);
    const fns = { onApply: vi.fn(), onClose: vi.fn() };
    const render = () =>
      act(async () => {
        root.render(<SettingsModal runtimeState={state} peerStatus={uiStatus("host-listen")} {...fns} />);
      });
    await render();
    await click("[data-testid='settings-tab-remote']");
    await click("[data-testid='start-pairing-ui']");
    expect(container.querySelector("[data-testid='pairing-uri-ui']")).not.toBeNull();

    for (let i = 0; i < 10; i += 1) {
      await advance(900);
      await render();
    }
    expect(statusSpy).toHaveBeenCalledTimes(9);
  });

  it("BUG-168: a paired response fills the Token, shows the saved message, and stops the interval", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    vi.spyOn(pairingBridge, "peerPairing").mockImplementation((_kind, action) =>
      Promise.resolve(action === "start" ? { pairingUri: "behavon-peer-pair:?x=1" } : { peerToken: "listen-paired-token-42" }),
    );
    const statusSpy = vi
      .spyOn(pairingBridge, "getRuntimePeerStatus")
      .mockResolvedValue(uiStatus("host-listen", { state: "waiting" }));
    const state = pairingState(listenPeer);
    const fns = { onApply: vi.fn(), onClose: vi.fn() };
    const render = () =>
      act(async () => {
        root.render(<SettingsModal runtimeState={state} peerStatus={uiStatus("host-listen")} {...fns} />);
      });
    await render();
    await click("[data-testid='settings-tab-remote']");
    await click("[data-testid='start-pairing-ui']");
    await advance(900);
    await render();
    statusSpy.mockResolvedValue(uiStatus("host-listen", { state: "paired", sas: "7 7" }));
    await advance(900);
    await render();

    expect(input("Token").value).toBe("listen-paired-token-42");
    expect(container.querySelector("[data-testid='peer-pairing-ui']")?.textContent).toContain("Paired and key saved.");
    expect(container.querySelector("[data-testid='pairing-uri-ui']")).toBeNull();
    const callsAtCompletion = statusSpy.mock.calls.length;
    expect(callsAtCompletion).toBe(1);
    await advance(5000);
    expect(statusSpy).toHaveBeenCalledTimes(callsAtCompletion);
  });

  // The three cases below hold one status request open, so the response arrives after the user acted.
  function heldStatus() {
    const releases: Array<(status: RuntimePeerStatus) => void> = [];
    const statusSpy = vi
      .spyOn(pairingBridge, "getRuntimePeerStatus")
      .mockImplementation(() => new Promise<RuntimePeerStatus>((resolve) => releases.push(resolve)));
    return { releases, statusSpy };
  }

  async function openOffer(onApply: (settings: AppSettings) => Promise<void>, onPairedSync?: (kind: string, patch: unknown) => void) {
    const state = pairingState(listenPeer);
    await act(async () => {
      root.render(
        <SettingsModal
          runtimeState={state}
          peerStatus={uiStatus("host-listen")}
          onApply={onApply}
          onClose={vi.fn()}
          {...(onPairedSync !== undefined ? { onPairedSettingsSync: onPairedSync } : {})}
        />,
      );
    });
    await click("[data-testid='settings-tab-remote']");
    await click("[data-testid='start-pairing-ui']");
  }

  it("BUG-168: a paired response that arrives after Cancel is dropped", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const pairingSpy = vi.spyOn(pairingBridge, "peerPairing").mockImplementation((_kind, action) =>
      Promise.resolve(action === "start" ? { pairingUri: "behavon-peer-pair:?x=1" } : { peerToken: "late-token" }),
    );
    const { releases } = heldStatus();
    await openOffer(vi.fn());
    await advance(1000);
    expect(releases).toHaveLength(1);
    const cancel = [...container.querySelectorAll<HTMLButtonElement>("[data-testid='peer-pairing-ui'] button")].find(
      (b) => b.textContent === "Cancel",
    )!;
    await act(async () => {
      cancel.click();
    });
    await act(async () => {
      releases[0]!(uiStatus("host-listen", { state: "paired", sas: "1 2" }));
    });
    await advance(0);

    expect(pairingSpy.mock.calls.map((call) => call[1])).toEqual(["start", "cancel"]);
    expect(input("Token").value).toBe("");
    expect(container.querySelector("[data-testid='peer-pairing-ui']")?.textContent).not.toContain("Paired and key saved.");
  });

  it("BUG-166: a paired response that arrives after the window closed is still saved", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const pairingSpy = vi.spyOn(pairingBridge, "peerPairing").mockImplementation((_kind, action) =>
      Promise.resolve(action === "start" ? { pairingUri: "behavon-peer-pair:?x=1" } : { peerToken: "late-token" }),
    );
    const { releases } = heldStatus();
    const onPairedSync = vi.fn();
    await openOffer(vi.fn(), onPairedSync);
    await advance(1000);
    expect(releases).toHaveLength(1);
    await act(async () => {
      root.render(<div />);
    });
    await act(async () => {
      releases[0]!(uiStatus("host-listen", { state: "paired", sas: "1 2" }));
    });
    await advance(0);

    expect(pairingSpy.mock.calls.map((call) => call[1])).toEqual(["start", "token"]);
    expect(onPairedSync).toHaveBeenCalledTimes(1);
    expect(onPairedSync.mock.calls[0]![1]).toEqual({ peerToken: "late-token" });
  });

  it("BUG-168: two status requests that overlap complete the pairing once", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const pairingSpy = vi.spyOn(pairingBridge, "peerPairing").mockImplementation((_kind, action) =>
      Promise.resolve(action === "start" ? { pairingUri: "behavon-peer-pair:?x=1" } : { peerToken: "once-token" }),
    );
    const { releases } = heldStatus();
    const onPairedSync = vi.fn();
    await openOffer(vi.fn(), onPairedSync);
    await advance(2000);
    expect(releases).toHaveLength(2);
    await act(async () => {
      for (const release of releases) release(uiStatus("host-listen", { state: "paired", sas: "1 2" }));
    });
    await advance(0);

    expect(pairingSpy.mock.calls.filter((call) => call[1] === "token")).toHaveLength(1);
    expect(onPairedSync).toHaveBeenCalledTimes(1);
    expect(input("Token").value).toBe("once-token");
  });
});

describe("SettingsModal dialog keyboard and focus (REVIEW-147)", () => {
  const state: RuntimeAppState = {
    settings: makeSettings(),
    uiSidecarReady: true,
    mcpSidecarReady: true,
    activeUiHttpUrl: "http://127.0.0.1:9229",
    activeUiBridgeUrl: "ws://127.0.0.1:9229/?token=t",
    activeMcpHttpUrl: "http://127.0.0.1:9228/mcp",
    activeMcpBridgeUrl: "ws://127.0.0.1:9228/?token=t",
    lastError: null,
      startupPhase: "ready",
  };

  it("moves focus into the dialog, closes once on Escape, and returns focus to the opener", async () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const onClose = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<SettingsModal runtimeState={state} onApply={vi.fn()} onClose={onClose} />);
      });
      const modal = container.querySelector(".dt-modal")!;
      expect(modal.contains(document.activeElement)).toBe(true);

      await act(async () => {
        document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, isComposing: true }));
      });
      expect(onClose).toHaveBeenCalledTimes(0);
      await act(async () => {
        document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(onClose).toHaveBeenCalledTimes(1);

      await act(async () => {
        root.unmount();
      });
      expect(document.activeElement).toBe(opener);
    } finally {
      container.remove();
      opener.remove();
    }
  });

  it("ignores header Close and Escape while applying, then shows an apply failure inside the dialog", async () => {
    let rejectApply!: (err: Error) => void;
    const onApply = vi.fn(() => new Promise<void>((_resolve, reject) => { rejectApply = reject; }));
    const onClose = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<SettingsModal runtimeState={state} onApply={onApply} onClose={onClose} />);
      });
      const buttons = Array.from(container.querySelectorAll("button"));
      const save = buttons.find((b) => b.textContent === "Save & Apply")!;
      const headerClose = container.querySelector(".dt-modal-header button") as HTMLButtonElement;
      await act(async () => {
        save.click();
      });
      expect(onApply).toHaveBeenCalledTimes(1);
      expect(headerClose.disabled).toBe(true);
      await act(async () => {
        headerClose.click();
        container.querySelector(".dt-modal")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(onClose).toHaveBeenCalledTimes(0);
      await act(async () => {
        rejectApply(new Error("listen EADDRINUSE 127.0.0.1:9229"));
      });
      expect(onClose).toHaveBeenCalledTimes(0);
      expect(container.textContent).toContain("listen EADDRINUSE 127.0.0.1:9229");
      expect(headerClose.disabled).toBe(false);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
