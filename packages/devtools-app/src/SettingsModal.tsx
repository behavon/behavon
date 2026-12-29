import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { getRuntimePeerStatus, peerPairing } from "./tauri-bridge.js";
import {
  buildConnectSnippet,
  buildCounterpartPeerSnippet,
  buildMcpClientConfigJson,
  formatPeerStatusBadge,
  generateRandomToken,
  isPeerConnectMode,
  isPeerListenMode,
  validateSettings,
  type AppSettings,
  type PeerMode,
  type PeerSettings,
  type PeerStatusInfo,
  type RuntimeAppState,
  type RuntimePeerStatus,
} from "./settings.js";

export interface SettingsModalProps {
  readonly runtimeState: RuntimeAppState;
  readonly peerStatus?: RuntimePeerStatus | null;
  readonly onClose: () => void;
  readonly onApply: (settings: AppSettings) => Promise<void>;
  readonly onPairedSettingsSync?: (kind: "ui" | "mcp", patch: Partial<PeerSettings>) => void;
}

/** Which copy button the latest copy belongs to and how it went. It never holds the copied text. */
interface CopyFeedback {
  readonly key: string;
  readonly status: "pending" | "copied" | "failed";
}

const COPIED_MARK_MS = 1500;
const COPY_FAILED_MARK_MS = 4000;

/**
 * Copies with navigator.clipboard, or through a temporary textarea when that is missing or refuses.
 * Resolves to whether a copy was reported as done; it does not reject. The textarea is removed again
 * whether the copy worked, failed or threw.
 */
async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    // Reading navigator.clipboard can itself throw where the page may not use it.
    const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (clipboard !== undefined && clipboard !== null) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the textarea fallback.
  }
  if (typeof document === "undefined" || !document.body) return false;
  const previouslyFocused = document.activeElement;
  let ta: HTMLTextAreaElement | undefined;
  try {
    ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    return typeof document.execCommand === "function" ? document.execCommand("copy") : false;
  } catch {
    return false;
  } finally {
    ta?.remove();
    // select() may have moved focus to the textarea; give it back to the button that was clicked.
    if (
      previouslyFocused instanceof HTMLElement &&
      previouslyFocused.isConnected &&
      document.activeElement !== previouslyFocused
    ) {
      try {
        previouslyFocused.focus();
      } catch {
        // Focus is a courtesy; the copy result stands.
      }
    }
  }
}

/**
 * A copy button that shows how the latest copy of its own text went. When the text changes or the
 * button goes away, the mark is withdrawn, so "Copied" never stands next to text that was not copied.
 */
function CopyButton({
  copyKey,
  text,
  feedback,
  onCopy,
  onInvalidate,
}: {
  readonly copyKey: string;
  readonly text: string;
  readonly feedback: CopyFeedback | null;
  readonly onCopy: (key: string, text: string) => void;
  readonly onInvalidate: (key: string) => void;
}): ReactElement {
  const shownText = useRef(text);
  useEffect(() => {
    if (shownText.current === text) return;
    shownText.current = text;
    onInvalidate(copyKey);
  }, [copyKey, text, onInvalidate]);
  useEffect(() => () => onInvalidate(copyKey), [copyKey, onInvalidate]);

  const status = feedback !== null && feedback.key === copyKey ? feedback.status : null;
  return (
    <button
      type="button"
      className="btn-secondary"
      data-testid={`copy-${copyKey}`}
      aria-busy={status === "pending"}
      onClick={() => onCopy(copyKey, text)}
    >
      {status === "pending" ? "Copying…" : status === "copied" ? "Copied" : status === "failed" ? "Copy failed" : "Copy"}
    </button>
  );
}

type PeerRoleChoice = "off" | "host" | "consumer";
type PeerDirectionChoice = "listen" | "connect";

function splitPeerMode(mode: PeerMode): {
  readonly role: PeerRoleChoice;
  readonly direction: PeerDirectionChoice;
} {
  if (mode === "host-listen") return { role: "host", direction: "listen" };
  if (mode === "host-reverse") return { role: "host", direction: "connect" };
  if (mode === "consumer-listen") return { role: "consumer", direction: "listen" };
  if (mode === "consumer-connect") return { role: "consumer", direction: "connect" };
  return { role: "off", direction: "listen" };
}

function combinePeerMode(role: PeerRoleChoice, direction: PeerDirectionChoice): PeerMode {
  if (role === "off") return "off";
  if (role === "host") return direction === "listen" ? "host-listen" : "host-reverse";
  return direction === "listen" ? "consumer-listen" : "consumer-connect";
}

/**
 * Pairing against the running server. A listener opens a one-time URI for the other peer; a connecting
 * peer pastes that URI. Both then show a code to compare, and the token lands in the draft to be saved.
 */
function PeerPairingSection({
  kind,
  title,
  peer,
  status,
  copyFeedback,
  onCopy,
  onCopyInvalidate,
  onChange,
  onPairedSync,
}: {
  readonly kind: "ui" | "mcp";
  readonly title: string;
  readonly peer: PeerSettings;
  readonly status: PeerStatusInfo | null | undefined;
  readonly copyFeedback: CopyFeedback | null;
  readonly onCopy: (key: string, text: string) => void;
  readonly onCopyInvalidate: (key: string) => void;
  readonly onChange: (next: PeerSettings) => void;
  readonly onPairedSync?: (patch: Partial<PeerSettings>) => void;
}): ReactElement {
  const [offerUri, setOfferUri] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [sas, setSas] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const listening = isPeerListenMode(peer.mode);
  const running = status !== null && status !== undefined && status.mode === peer.mode;
  // Completion handlers run after an await, so they read the peer and callbacks of the latest render.
  const latest = useRef({ peer, onChange, onPairedSync });
  useEffect(() => {
    latest.current = { peer, onChange, onPairedSync };
  });

  // Set by Cancel: a status response that arrives after it is dropped.
  const offerCancelled = useRef(false);

  useEffect(() => {
    if (offerUri === null) return undefined;
    // One offer completes once, also when two status requests overlap. A response that arrives after
    // the window closed still completes, because the other peer already holds the pairing.
    let completed = false;
    const timer = setInterval(() => {
      void (async () => {
        const all = await getRuntimePeerStatus().catch(() => null);
        const pairing = all?.[kind]?.pairing;
        if (completed || offerCancelled.current || pairing === undefined || pairing.state === "waiting") return;
        completed = true;
        setOfferUri(null);
        if (pairing.state !== "paired") {
          setMessage(`Pairing ${pairing.state}${pairing.error !== undefined ? `: ${pairing.error}` : ""}.`);
          return;
        }
        const result = (await peerPairing(kind, "token")) as { readonly peerToken: string | null };
        if (result.peerToken !== null) {
          latest.current.onChange({ ...latest.current.peer, peerToken: result.peerToken });
          latest.current.onPairedSync?.({ peerToken: result.peerToken });
        }
        setSas(pairing.sas ?? null);
        setMessage("Paired and key saved.");
      })();
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [offerUri, kind]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch (err: unknown) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const copyId = `pair-${kind}`;
  return (
    <div className="dt-snippet-block" data-testid={`peer-pairing-${kind}`}>
      <div className="dt-snippet-header">
        <span>Pairing</span>
        <button
          type="button"
          className="btn-secondary"
          data-testid={`forget-peer-key-${kind}`}
          disabled={peer.peerToken.length === 0}
          onClick={() => {
            onChange({ ...peer, peerToken: "" });
            setSas(null);
            setMessage("Key removed. Save to apply; the other peer can no longer connect with it.");
          }}
        >
          Forget Key
        </button>
      </div>
      {!running ? (
        <p className="dt-hint">Save these peer settings first; pairing runs on the running server.</p>
      ) : listening ? (
        offerUri === null ? (
          <button
            type="button"
            className="btn-secondary"
            data-testid={`start-pairing-${kind}`}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const offer = (await peerPairing(kind, "start", {})) as { readonly pairingUri: string };
                offerCancelled.current = false;
                setSas(null);
                setOfferUri(offer.pairingUri);
              })
            }
          >
            Start Pairing
          </button>
        ) : (
          <>
            <p className="dt-hint">Paste this one-time URI into the other peer. It contains a secret.</p>
            <pre data-testid={`pairing-uri-${kind}`}>{offerUri}</pre>
            <div className="dt-token-row">
              <CopyButton
                copyKey={copyId}
                text={offerUri}
                feedback={copyFeedback}
                onCopy={onCopy}
                onInvalidate={onCopyInvalidate}
              />
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  void run(async () => {
                    offerCancelled.current = true;
                    try {
                      await peerPairing(kind, "cancel");
                    } catch (err: unknown) {
                      offerCancelled.current = false;
                      throw err;
                    }
                    setOfferUri(null);
                  })
                }
              >
                Cancel
              </button>
            </div>
          </>
        )
      ) : (
        <div className="dt-token-row">
          <input
            type="text"
            aria-label={`${title} Pairing URI`}
            placeholder="behavon-peer-pair:?url=…"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
          />
          <button
            type="button"
            className="btn-secondary"
            data-testid={`accept-pairing-${kind}`}
            disabled={busy || pasted.trim().length === 0}
            onClick={() =>
              void run(async () => {
                const result = (await peerPairing(kind, "accept", {
                  pairingUri: pasted.trim(),
                  role: peer.mode.startsWith("host") ? "host" : "consumer",
                  ...(peer.label.trim().length > 0 ? { label: peer.label.trim() } : {}),
                })) as { readonly sas: string; readonly peerToken: string; readonly remoteUrl: string };
                latest.current.onChange({
                  ...latest.current.peer,
                  remoteUrl: result.remoteUrl,
                  peerToken: result.peerToken,
                });
                latest.current.onPairedSync?.({ remoteUrl: result.remoteUrl, peerToken: result.peerToken });
                setPasted("");
                setSas(result.sas);
                setMessage("Paired and key saved.");
              })
            }
          >
            Pair
          </button>
        </div>
      )}
      {sas !== null && (
        <p data-testid={`pairing-sas-${kind}`}>
          Code: <strong>{sas}</strong> — check that the other peer shows the same code.
        </p>
      )}
      {message !== null && <p className="dt-hint">{message}</p>}
    </div>
  );
}

function PeerCard({
  kind,
  title,
  enabled,
  peer,
  status,
  copyFeedback,
  onCopy,
  onCopyInvalidate,
  onChange,
  onPairedSync,
}: {
  readonly kind: "ui" | "mcp";
  readonly title: string;
  readonly enabled: boolean;
  readonly peer: PeerSettings;
  readonly status: PeerStatusInfo | null | undefined;
  readonly copyFeedback: CopyFeedback | null;
  readonly onCopy: (key: string, text: string) => void;
  readonly onCopyInvalidate: (key: string) => void;
  readonly onChange: (next: PeerSettings) => void;
  readonly onPairedSync?: (patch: Partial<PeerSettings>) => void;
}): ReactElement {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const { role, direction } = splitPeerMode(peer.mode);
  const copyId = `peer-${kind}`;

  const handleRoleChange = (nextRole: PeerRoleChoice) => {
    const defaultDir: PeerDirectionChoice = nextRole === "consumer" ? "connect" : "listen";
    const nextMode = combinePeerMode(nextRole, role === "off" ? defaultDir : direction);
    const nextToken =
      nextMode !== "off" && peer.peerToken.trim().length < 8
        ? generateRandomToken()
        : peer.peerToken;
    onChange({ ...peer, mode: nextMode, peerToken: nextToken });
  };

  const handleDirectionChange = (nextDir: PeerDirectionChoice) => {
    onChange({ ...peer, mode: combinePeerMode(role, nextDir) });
  };

  return (
    <section
      className="dt-snippet-block"
      data-testid={`peer-card-${kind}`}
      style={{ padding: "12px", opacity: enabled ? 1 : 0.6 }}
    >
      <div className="dt-snippet-header" style={{ marginBottom: "8px" }}>
        <strong>{title}</strong>
        <span data-testid={`peer-status-${kind}`} className="dt-hint" style={{ margin: 0 }}>
          {enabled ? formatPeerStatusBadge(status) : "Disabled (local sidecar is off)"}
        </span>
      </div>

      {!enabled ? (
        <p className="dt-hint" data-testid={`peer-disabled-hint-${kind}`}>
          Enable the local {kind.toUpperCase()} sidecar in the Local tab to configure remote PQC v2 peering.
        </p>
      ) : (
        <>
          <div className="dt-field">
            <span className="dt-label">1. Role</span>
            <div className="dt-radio-row">
              <label>
                <input
                  type="radio"
                  name={`peer-role-${kind}`}
                  checked={role === "off"}
                  onChange={() => handleRoleChange("off")}
                />
                <span>Off (Local only)</span>
              </label>
              <label>
                <input
                  type="radio"
                  name={`peer-role-${kind}`}
                  checked={role === "host"}
                  onChange={() => handleRoleChange("host")}
                />
                <span>Share this machine (Host)</span>
              </label>
              <label>
                <input
                  type="radio"
                  name={`peer-role-${kind}`}
                  checked={role === "consumer"}
                  onChange={() => handleRoleChange("consumer")}
                />
                <span>View remote machine (Consumer)</span>
              </label>
            </div>
          </div>

          {role !== "off" && (
            <>
              <div className="dt-field">
                <span className="dt-label">2. Connection Direction</span>
                <div className="dt-radio-row">
                  <label>
                    <input
                      type="radio"
                      name={`peer-dir-${kind}`}
                      checked={direction === "listen"}
                      onChange={() => handleDirectionChange("listen")}
                    />
                    <span>Wait for connection (Listen)</span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name={`peer-dir-${kind}`}
                      checked={direction === "connect"}
                      onChange={() => handleDirectionChange("connect")}
                    />
                    <span>Connect outbound (Connect)</span>
                  </label>
                </div>
              </div>

              {isPeerListenMode(peer.mode) && (
                <>
                  <label className="dt-field">
                    <span className="dt-label">Peer Listen Port</span>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      aria-label={`${title} Listen Port`}
                      value={peer.listenPort}
                      onChange={(e) => onChange({ ...peer, listenPort: Number(e.target.value) })}
                    />
                  </label>
                  <div style={{ marginBottom: "8px" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setShowAdvanced((v) => !v)}
                    >
                      {showAdvanced ? "Hide Advanced" : "Advanced (Bind Host)"}
                    </button>
                  </div>
                  {showAdvanced && (
                    <label className="dt-field">
                      <span className="dt-label">Bind Host</span>
                      <input
                        type="text"
                        aria-label={`${title} Bind Host`}
                        value={peer.listenHost}
                        onChange={(e) => onChange({ ...peer, listenHost: e.target.value })}
                      />
                    </label>
                  )}
                </>
              )}

              {isPeerConnectMode(peer.mode) && (
                <label className="dt-field">
                  <span className="dt-label">Remote Peer URL (`ws://` or `wss://`)</span>
                  <input
                    type="text"
                    placeholder={`ws://192.168.1.10:${kind === "ui" ? 9231 : 9230}/peer`}
                    aria-label={`${title} Remote URL`}
                    value={peer.remoteUrl}
                    onChange={(e) => onChange({ ...peer, remoteUrl: e.target.value })}
                  />
                </label>
              )}

              <div className="dt-field">
                <span className="dt-label">Peer Token (PQC v2 PSK, min 8 chars)</span>
                <div className="dt-token-row">
                  <input
                    type="text"
                    aria-label={`${title} Token`}
                    value={peer.peerToken}
                    onChange={(e) => onChange({ ...peer, peerToken: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    data-testid={`regen-peer-token-${kind}`}
                    onClick={() => onChange({ ...peer, peerToken: generateRandomToken() })}
                  >
                    Regenerate
                  </button>
                </div>
              </div>

              <label className="dt-field">
                <span className="dt-label">Optional Peer Label</span>
                <input
                  type="text"
                  placeholder="e.g. prod-staging-a"
                  aria-label={`${title} Label`}
                  value={peer.label}
                  onChange={(e) => onChange({ ...peer, label: e.target.value })}
                />
              </label>

              <PeerPairingSection
                kind={kind}
                title={title}
                peer={peer}
                status={status}
                copyFeedback={copyFeedback}
                onCopy={onCopy}
                onCopyInvalidate={onCopyInvalidate}
                onChange={onChange}
                onPairedSync={onPairedSync}
              />

              {isPeerListenMode(peer.mode) && (
                <div className="dt-snippet-block">
                  <div className="dt-snippet-header">
                    <span>Counterpart Connection Info &amp; CLI</span>
                    <CopyButton
                      copyKey={copyId}
                      text={buildCounterpartPeerSnippet(kind, peer)}
                      feedback={copyFeedback}
                      onCopy={onCopy}
                      onInvalidate={onCopyInvalidate}
                    />
                  </div>
                  <pre data-testid={`peer-snippet-${kind}`}>
                    {buildCounterpartPeerSnippet(kind, peer)}
                  </pre>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

export function SettingsModal({
  runtimeState,
  peerStatus,
  onClose,
  onApply,
  onPairedSettingsSync,
}: SettingsModalProps): ReactElement {
  const [activeTab, setActiveTab] = useState<"local" | "remote">("local");
  const [draft, setDraft] = useState<AppSettings>(runtimeState.settings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(runtimeState.lastError);
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedback | null>(null);
  /** Number of the latest copy whose result may still be shown; raised to withdraw it. */
  const copyAttemptRef = useRef(0);
  const copyAttemptKeyRef = useRef<string | null>(null);
  const copyInFlightRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const connectSnippet = buildConnectSnippet(draft);
  const mcpConfigJson = buildMcpClientConfigJson(draft);

  const clearCopyTimer = useCallback(() => {
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  const copyText = useCallback(
    (key: string, text: string) => {
      // One copy at a time: the clipboard then holds what the mark says it holds.
      if (copyInFlightRef.current) return;
      copyInFlightRef.current = true;
      const attempt = ++copyAttemptRef.current;
      copyAttemptKeyRef.current = key;
      clearCopyTimer();
      setCopyFeedback({ key, status: "pending" });
      void copyTextWithFallback(text).then((ok) => {
        copyInFlightRef.current = false;
        // Withdrawn meanwhile: the text changed, its button went away, or the modal closed.
        if (attempt !== copyAttemptRef.current) return;
        setCopyFeedback({ key, status: ok ? "copied" : "failed" });
        copyTimerRef.current = setTimeout(
          () => {
            copyTimerRef.current = null;
            if (attempt !== copyAttemptRef.current) return;
            copyAttemptKeyRef.current = null;
            setCopyFeedback(null);
          },
          ok ? COPIED_MARK_MS : COPY_FAILED_MARK_MS,
        );
      });
    },
    [clearCopyTimer],
  );

  const invalidateCopy = useCallback(
    (key: string) => {
      if (copyAttemptKeyRef.current !== key) return;
      copyAttemptRef.current += 1;
      copyAttemptKeyRef.current = null;
      clearCopyTimer();
      setCopyFeedback(null);
    },
    [clearCopyTimer],
  );

  useEffect(
    () => () => {
      copyAttemptRef.current += 1;
      copyAttemptKeyRef.current = null;
      clearCopyTimer();
    },
    [clearCopyTimer],
  );

  // aria-modal dialog: move focus inside on open, give it back to the opener on close (REVIEW-147).
  const dialogRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => {
      if (opener !== null && opener !== document.body && opener.isConnected) opener.focus();
    };
  }, []);

  const handleSave = async () => {
    const validationError = validateSettings(draft);
    if (validationError !== null) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const normalized: AppSettings = {
        ...draft,
        uiToken: draft.uiToken.trim(),
        mcpToken: draft.mcpToken.trim(),
        uiPeer: {
          ...draft.uiPeer,
          listenHost: draft.uiPeer.listenHost.trim(),
          remoteUrl: draft.uiPeer.remoteUrl.trim(),
          peerToken: draft.uiPeer.peerToken.trim(),
          label: draft.uiPeer.label.trim(),
        },
        mcpPeer: {
          ...draft.mcpPeer,
          listenHost: draft.mcpPeer.listenHost.trim(),
          remoteUrl: draft.mcpPeer.remoteUrl.trim(),
          peerToken: draft.mcpPeer.peerToken.trim(),
          label: draft.mcpPeer.label.trim(),
        },
      };
      await onApply(normalized);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="dt-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Behavon DevTools Settings"
      onKeyDown={(event) => {
        // Escape does what the header Close does; ignored while an IME composition is active or while applying.
        if (event.key === "Escape" && !event.nativeEvent.isComposing && !saving) onClose();
      }}
    >
      <div className="dt-modal" ref={dialogRef} tabIndex={-1}>
        <header className="dt-modal-header">
          <h2>Behavon DevTools Settings</h2>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Close
          </button>
        </header>

        <div className="dt-radio-row" style={{ padding: "8px 16px 0 16px" }} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "local"}
            data-testid="settings-tab-local"
            className={activeTab === "local" ? "btn-primary" : "btn-secondary"}
            onClick={() => setActiveTab("local")}
          >
            Local (UI / MCP)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "remote"}
            data-testid="settings-tab-remote"
            className={activeTab === "remote" ? "btn-primary" : "btn-secondary"}
            onClick={() => setActiveTab("remote")}
          >
            Remote Peer (PQC v2)
          </button>
        </div>

        <div className="dt-modal-body">
          {activeTab === "local" ? (
            <>
              <div className="dt-field">
                <span className="dt-label">Local Sidecars (127.0.0.1)</span>
                <div className="dt-radio-row">
                  <label>
                    <input
                      type="checkbox"
                      aria-label="Enable Local UI Sidecar"
                      checked={draft.uiEnabled}
                      onChange={(e) => setDraft((prev) => ({ ...prev, uiEnabled: e.target.checked }))}
                    />
                    <span>UI Sidecar ({runtimeState.uiSidecarReady ? "Running" : "Stopped"})</span>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      aria-label="Enable Local MCP Sidecar"
                      checked={draft.mcpEnabled}
                      onChange={(e) => setDraft((prev) => ({ ...prev, mcpEnabled: e.target.checked }))}
                    />
                    <span>MCP HTTP Sidecar ({runtimeState.mcpSidecarReady ? "Running" : "Stopped"})</span>
                  </label>
                </div>
              </div>

              {draft.uiEnabled && (
                <>
                  <label className="dt-field">
                    <span className="dt-label">UI Bridge Port (127.0.0.1)</span>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      aria-label="UI Bridge Port"
                      value={draft.uiPort}
                      onChange={(e) => setDraft((prev) => ({ ...prev, uiPort: Number(e.target.value) }))}
                    />
                  </label>

                  <div className="dt-field">
                    <span className="dt-label">Local UI Token</span>
                    <div className="dt-token-row">
                      <input
                        type="text"
                        aria-label="Local UI Token"
                        value={draft.uiToken}
                        onChange={(e) => setDraft((prev) => ({ ...prev, uiToken: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="btn-secondary"
                        data-testid="regen-ui-token-btn"
                        onClick={() => setDraft((prev) => ({ ...prev, uiToken: generateRandomToken() }))}
                      >
                        Regenerate
                      </button>
                    </div>
                  </div>
                </>
              )}

              {draft.mcpEnabled && (
                <>
                  <label className="dt-field">
                    <span className="dt-label">MCP HTTP &amp; Bridge Port (127.0.0.1)</span>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      aria-label="MCP Bridge Port"
                      value={draft.mcpPort}
                      onChange={(e) => setDraft((prev) => ({ ...prev, mcpPort: Number(e.target.value) }))}
                    />
                  </label>

                  <div className="dt-field">
                    <span className="dt-label">Local MCP Token</span>
                    <div className="dt-token-row">
                      <input
                        type="text"
                        aria-label="Local MCP Token"
                        value={draft.mcpToken}
                        onChange={(e) => setDraft((prev) => ({ ...prev, mcpToken: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="btn-secondary"
                        data-testid="regen-mcp-token-btn"
                        onClick={() => setDraft((prev) => ({ ...prev, mcpToken: generateRandomToken() }))}
                      >
                        Regenerate
                      </button>
                    </div>
                  </div>
                </>
              )}

              <label className="dt-field">
                <span className="dt-label">Block an IP after delayed-block failures in a row</span>
                <input
                  type="number"
                  min={1}
                  aria-label="Block After Delayed Failures"
                  max={1_000_000}
                  value={draft.blockAfterDelayedFailures}
                  onChange={(e) => setDraft((prev) => ({ ...prev, blockAfterDelayedFailures: Number(e.target.value) }))}
                />
              </label>
              <label className="dt-field">
                <span className="dt-label">Block an IP after data a Behavon app never sends</span>
                <input
                  type="number"
                  min={1}
                  aria-label="Block After Permanent Failures"
                  max={1_000_000}
                  value={draft.blockAfterPermanentFailures}
                  onChange={(e) => setDraft((prev) => ({ ...prev, blockAfterPermanentFailures: Number(e.target.value) }))}
                />
              </label>
              <p className="dt-hint">
                Applies to the bridge and peer ports. A wrong token, another protocol version or a handshake timeout
                blocks the IP for a while; data that is not in Behavon's format, or too much of it before
                authentication, counts toward the second number. Blocked IPs are listed one per line in{" "}
                <code>behavon-devtools/blocked-ips.txt</code> in the user config folder; delete a line to unblock.
              </p>

              <label className="dt-field">
                <span className="dt-label">Source editor</span>
                <select
                  value={draft.editor}
                  onChange={(event) => {
                    const editor = event.target.value as AppSettings["editor"];
                    setDraft((prev) => ({ ...prev, editor }));
                  }}
                >
                  <option value="vscode">VS Code</option>
                  <option value="cursor">Cursor</option>
                  <option value="notepad">Notepad (file only)</option>
                  <option value="notepad++">Notepad++</option>
                  <option value="visualstudio">Visual Studio (file only)</option>
                  <option value="custom">Custom</option>
                </select>
              </label>
              {draft.editor === "custom" && (
                <label className="dt-field">
                  <span className="dt-label">Editor command</span>
                  <input
                    type="text"
                    value={draft.editorCommand}
                    onChange={(event) => {
                      const editorCommand = event.target.value;
                      setDraft((prev) => ({ ...prev, editorCommand }));
                    }}
                  />
                  <span className="dt-hint">
                    Use an absolute executable path. Quote paths with spaces. Include {"{file}"} and optionally
                    {" {line}"} and {"{column}"}.
                  </span>
                </label>
              )}
              {Object.entries(draft.projectRoots).map(([origin, folder]) => (
                <div className="dt-field" key={origin}>
                  <span className="dt-label">{origin}</span>
                  <span>{folder}</span>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setDraft((prev) => {
                      const projectRoots = { ...prev.projectRoots };
                      delete projectRoots[origin];
                      return { ...prev, projectRoots };
                    })}
                  >
                    Forget project folder
                  </button>
                </div>
              ))}

              {(draft.uiEnabled || draft.mcpEnabled) && (
                <div className="dt-snippet-block">
                  <div className="dt-snippet-header">
                    <span>Behavon App Snippet (`connectInspectionBridge`)</span>
                    <CopyButton
                      copyKey="connect"
                      text={connectSnippet}
                      feedback={copyFeedback}
                      onCopy={copyText}
                      onInvalidate={invalidateCopy}
                    />
                  </div>
                  <pre data-testid="connect-snippet">{connectSnippet}</pre>
                </div>
              )}

              {draft.mcpEnabled && (
                <div className="dt-snippet-block">
                  <div className="dt-snippet-header">
                    <span>MCP Client Config JSON (Streamable HTTP)</span>
                    <CopyButton
                      copyKey="mcp"
                      text={mcpConfigJson}
                      feedback={copyFeedback}
                      onCopy={copyText}
                      onInvalidate={invalidateCopy}
                    />
                  </div>
                  <pre data-testid="mcp-snippet">{mcpConfigJson}</pre>
                </div>
              )}

              <p className="dt-hint">
                Local UI and MCP sidecars bind only to <code>127.0.0.1</code> with independent tokens. AI agents connect
                over Streamable HTTP at <code>http://127.0.0.1:{draft.mcpPort}/mcp</code> while this app is running.
              </p>
            </>
          ) : (
            <>
              <p className="dt-hint">
                Connect two DevTools nodes directly over PQC v2 (<code>X25519 + ML-KEM-768 + scrypt PSK + ChaCha20-Poly1305</code>)
                without nginx or TLS certificates. Changing only Remote Peer settings applies dynamically without
                restarting local sidecars or dropping active sessions.
              </p>

              <PeerCard
                kind="ui"
                title="UI Peer (PQC v2)"
                enabled={draft.uiEnabled}
                peer={draft.uiPeer}
                status={peerStatus?.ui}
                copyFeedback={copyFeedback}
                onCopy={copyText}
                onCopyInvalidate={invalidateCopy}
                onChange={(uiPeer) => setDraft((prev) => ({ ...prev, uiPeer }))}
                onPairedSync={onPairedSettingsSync ? (patch) => onPairedSettingsSync("ui", patch) : undefined}
              />

              <PeerCard
                kind="mcp"
                title="MCP Peer (PQC v2)"
                enabled={draft.mcpEnabled}
                peer={draft.mcpPeer}
                status={peerStatus?.mcp}
                copyFeedback={copyFeedback}
                onCopy={copyText}
                onCopyInvalidate={invalidateCopy}
                onChange={(mcpPeer) => setDraft((prev) => ({ ...prev, mcpPeer }))}
                onPairedSync={onPairedSettingsSync ? (patch) => onPairedSettingsSync("mcp", patch) : undefined}
              />
            </>
          )}

          <p
            className={copyFeedback !== null && copyFeedback.status !== "pending" ? "dt-hint" : undefined}
            role="status"
            aria-live="polite"
            data-testid="copy-status"
            style={{ margin: copyFeedback !== null && copyFeedback.status !== "pending" ? undefined : 0 }}
          >
            {copyFeedback?.status === "copied"
              ? "Copied to the clipboard."
              : copyFeedback?.status === "failed"
                ? "Copy failed. Try again, or select the text and copy it by hand."
                : ""}
          </p>

          {error !== null && (
            <div className="dt-error" role="alert">
              {error}
            </div>
          )}
        </div>

        <footer className="dt-modal-footer">
          {runtimeState.startupPhase === "starting" && (
            // REVIEW-160: applying now would race the background startup for the same ports.
            <span className="dt-hint" data-testid="save-disabled-starting">
              The local servers are still starting. Save is available once startup finishes.
            </span>
          )}
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleSave()}
            disabled={saving || runtimeState.startupPhase === "starting"}
          >
            {saving ? "Applying…" : "Save & Apply"}
          </button>
        </footer>
      </div>
    </div>
  );
}
