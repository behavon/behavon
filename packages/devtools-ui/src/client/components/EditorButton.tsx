import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import type { GetHookSitesQueryResult, HookSourceLocation, ModelId } from "behavon/inspector";
import type { DevToolsClientAdapter } from "../api/devtools-client.js";

export const EditorContext = createContext<{
  readonly adapter: DevToolsClientAdapter;
  readonly sessionId: string;
  readonly runtimeId: string;
  readonly onOpenInEditor: (location: HookSourceLocation) => Promise<void>;
} | null>(null);

export function EditorButton({ modelId, hookIndex }: {
  readonly modelId: ModelId | undefined;
  readonly hookIndex?: number | undefined;
}) {
  const editor = useContext(EditorContext);
  const request = useRef(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    setPending(false);
    setError("");
    return () => { request.current++; };
  }, [editor?.adapter, editor?.sessionId, editor?.runtimeId, editor?.onOpenInEditor, modelId, hookIndex]);

  if (!editor || modelId === undefined) return null;
  const label = hookIndex === undefined ? "first available Hook" : `Hook [${hookIndex}]`;
  async function open() {
    if (!editor || pending) return;
    const id = ++request.current;
    setPending(true);
    setError("");
    try {
      const result = await editor.adapter.query<GetHookSitesQueryResult>(
        editor.sessionId, "getHookSites", { modelId },
      );
      if (request.current !== id) return;
      const locations = result?.found && result.modelId === modelId && Array.isArray(result.locations)
        ? result.locations : [];
      const location = hookIndex === undefined ? locations.find((site) => site != null) : locations[hookIndex];
      if (!location) {
        setError("Source location unavailable for this session or Hook.");
        return;
      }
      await editor.onOpenInEditor(location);
    } catch (reason) {
      if (request.current === id) setError(`Could not open editor: ${String(reason)}`);
    } finally {
      if (request.current === id) setPending(false);
    }
  }

  return (
    <>
      <button type="button" className="pill-btn" disabled={pending} onClick={open}
        aria-label={`Open Model #${modelId} ${label} in editor`}>
        {pending ? "Opening…" : `Open ${label} in editor`}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}
