import { afterEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

import {
  applyAppSettings,
  createTauriProxyFetch,
  getRuntimeAppState,
  isTauriRuntime,
  saveExportJsonFile,
  openInEditor,
} from "../src/tauri-bridge.js";
import { DEFAULT_APP_SETTINGS } from "../src/settings.js";

describe("tauri-bridge (browser fallback & Tauri invoke paths)", () => {
  it("passes the source location only through Tauri", async () => {
    const location = { file: "src/app.ts", line: 7, column: 3, origin: "http://localhost:5173" };
    await expect(openInEditor(location)).rejects.toThrow("desktop app");
    expect(invokeMock).not.toHaveBeenCalled();
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    await openInEditor(location);
    expect(invokeMock).toHaveBeenCalledWith("open_in_editor", { location });
  });

  afterEach(() => {
    invokeMock.mockReset();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  it("returns separate UI/MCP tokens and no mcpBinaryPath outside Tauri runtime", async () => {
    expect(isTauriRuntime()).toBe(false);
    const state = await getRuntimeAppState();
    expect(state.settings.uiToken.length).toBeGreaterThanOrEqual(8);
    expect(state.settings.mcpToken.length).toBeGreaterThanOrEqual(8);
    expect(state.settings.uiToken).not.toBe(state.settings.mcpToken);
    expect("mcpBinaryPath" in state).toBe(false);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("invokes Tauri commands when __TAURI_INTERNALS__ is present", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    expect(isTauriRuntime()).toBe(true);

    const mockState = {
      settings: { ...DEFAULT_APP_SETTINGS, uiToken: "ui-tok-1234", mcpToken: "mcp-tok-5678" },
      uiSidecarReady: true,
      mcpSidecarReady: true,
      activeUiHttpUrl: "http://127.0.0.1:9229",
      activeUiBridgeUrl: "ws://127.0.0.1:9229/?token=ui-tok-1234",
      activeMcpHttpUrl: "http://127.0.0.1:9228/mcp",
      activeMcpBridgeUrl: "ws://127.0.0.1:9228/?token=mcp-tok-5678",
      lastError: null,
    };
    invokeMock.mockResolvedValueOnce(mockState);
    const state = await getRuntimeAppState();
    expect(invokeMock).toHaveBeenCalledWith("get_runtime_state");
    expect(state.activeMcpHttpUrl).toBe("http://127.0.0.1:9228/mcp");

    invokeMock.mockResolvedValueOnce(mockState);
    await applyAppSettings(mockState.settings);
    expect(invokeMock).toHaveBeenCalledWith("apply_settings", { settings: mockState.settings });

    invokeMock.mockResolvedValueOnce(true);
    const saved = await saveExportJsonFile("session.json", "{}");
    expect(saved).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("save_json_file", {
      filename: "session.json",
      content: "{}",
    });

    invokeMock.mockResolvedValueOnce({
      status: 200,
      body: JSON.stringify({ ok: true }),
      contentType: "application/json; charset=utf-8",
    });
    const proxyFetch = createTauriProxyFetch();
    const res = await proxyFetch("/api/sessions", { method: "POST", body: "{}" });
    expect(invokeMock).toHaveBeenCalledWith("proxy_api", {
      path: "/api/sessions",
      method: "POST",
      body: "{}",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
