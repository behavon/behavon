import { StrictMode, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import Behavon, { type ModelInstance } from "behavon";
import { InspectorApp } from "./App.js";
import { createDevToolsClientAdapter, type DevToolsClientAdapter } from "./api/devtools-client.js";
import {
  InspectorAppModel,
  type InspectorModelInput,
  type InspectorPort,
  type InspectorViewState,
} from "./models/inspector-model.js";
import { parseDeepLinkParams } from "./models/ui-persistence.js";
import "./styles.css";

const TOKEN_STORAGE_KEY = "behavon-devtools-token";

interface InitialAuth {
  /** The token for this page's requests, if the address or the storage had one. */
  readonly token: string | undefined;
  /** The token from the address could not be kept in sessionStorage. */
  readonly storageFailed: boolean;
  /** The address had a token and could not be rewritten without it. */
  readonly addressCleanupFailed: boolean;
}

/** Saves the token for later loads of this tab. On failure it also tries to drop an older saved one. */
function storeToken(token: string): boolean {
  try {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    return true;
  } catch {
    try {
      // Otherwise the next load would send the older token instead of asking.
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // Nothing more can be done here; the caller reports that the token was not saved.
    }
    return false;
  }
}

function readStoredToken(): string | undefined {
  try {
    const stored = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    return stored !== null && stored.length > 0 ? stored : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads the token of the `#token=...` link, takes every `token` key out of the address, and saves the
 * token. The three steps do not depend on one another: a token read from the address is used for this
 * page even when the address cannot be rewritten or the storage refuses it.
 */
function readInitialAuth(): InitialAuth {
  let fromHash: string | undefined;
  let addressCleanupFailed = false;
  let params: URLSearchParams | undefined;
  try {
    const hash = window.location.hash.replace(/^#/, "");
    if (hash.length > 0) {
      const parsed = new URLSearchParams(hash);
      if (parsed.has("token")) {
        params = parsed;
        const first = parsed.get("token");
        if (first !== null && first.length > 0) fromHash = first;
      }
    }
  } catch {
    // An address that cannot be read has no token to offer.
  }

  if (params !== undefined) {
    try {
      params.delete("token");
      const remaining = params.toString();
      const nextUrl = `${window.location.pathname}${window.location.search}${remaining.length > 0 ? `#${remaining}` : ""}`;
      window.history.replaceState(null, "", nextUrl);
    } catch {
      addressCleanupFailed = true;
    }
  }

  if (fromHash !== undefined) {
    return { token: fromHash, storageFailed: !storeToken(fromHash), addressCleanupFailed };
  }
  return { token: readStoredToken(), storageFailed: false, addressCleanupFailed };
}

export function attachPageLifecycle(
  win: Pick<Window, "addEventListener" | "removeEventListener">,
  model: { dispose(): void; refreshNow(): void },
): () => void {
  let disposed = false;
  const onPageHide = (event: PageTransitionEvent): void => {
    if (event.persisted || disposed) return;
    disposed = true;
    win.removeEventListener("pagehide", onPageHide);
    win.removeEventListener("pageshow", onPageShow);
    model.dispose();
  };
  const onPageShow = (event: PageTransitionEvent): void => {
    if (event.persisted && !disposed) {
      model.refreshNow();
    }
  };
  win.addEventListener("pagehide", onPageHide);
  win.addEventListener("pageshow", onPageShow);
  return () => {
    win.removeEventListener("pagehide", onPageHide);
    win.removeEventListener("pageshow", onPageShow);
  };
}

export function StandaloneApp({
  appModel,
  adapter,
  initialUnauthorized = false,
  initialStorageFailed = false,
  addressCleanupFailed = false,
  onRegisterUnauthorized,
}: {
  readonly appModel: ModelInstance<InspectorModelInput, InspectorViewState, InspectorPort>;
  readonly adapter: DevToolsClientAdapter;
  readonly initialUnauthorized?: boolean;
  /** The token of the link could not be saved; it lasts until this page is reloaded. */
  readonly initialStorageFailed?: boolean;
  /** The token could not be taken out of the address when the page started. */
  readonly addressCleanupFailed?: boolean;
  readonly onRegisterUnauthorized: (cb: () => void) => (() => void) | void;
}) {
  const [needsToken, setNeedsToken] = useState(initialUnauthorized);
  const [tokenInput, setTokenInput] = useState("");
  const [storageFailed, setStorageFailed] = useState(initialStorageFailed);

  useEffect(() => {
    const cleanup = onRegisterUnauthorized(() => setNeedsToken(true));
    return typeof cleanup === "function" ? cleanup : undefined;
  }, [onRegisterUnauthorized]);

  const handleApplyToken = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = tokenInput.trim();
    if (trimmed.length === 0) return;
    setStorageFailed(!storeToken(trimmed));
    adapter.setToken?.(trimmed);
    setNeedsToken(false);
    setTokenInput("");
    appModel.refreshNow();
  };

  return (
    <>
      {needsToken && (
        <form className="auth-banner" onSubmit={handleApplyToken}>
          <span>DevTools API token required (401):</span>
          <input
            type="password"
            className="input-compact auth-banner-input"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="Paste token from CLI output"
          />
          <button type="submit" className="btn-primary">Authenticate</button>
        </form>
      )}
      {addressCleanupFailed && (
        <div className="auth-banner" role="alert" data-testid="auth-address-notice">
          The API token could not be removed from this page's address. Check the address bar before you copy or
          share the address, and share links made with Copy Deep Link URL instead; they never include the token.
        </div>
      )}
      {storageFailed && (
        <div className="auth-banner" role="status" data-testid="auth-storage-notice">
          This browser did not let the page save the API token. It is used for this page only; after a reload, open
          the token link again or enter the token when asked.
        </div>
      )}
      <InspectorApp appModel={appModel} adapter={adapter} syncUrl />
    </>
  );
}

const rootEl = document.getElementById("root");
if (rootEl !== null) {
  let notifyUnauthorized: (() => void) | undefined;
  let pendingUnauthorized = false;
  const initialAuth = readInitialAuth();
  const initialDeepLink = parseDeepLinkParams(window.location.search);

  const adapter = createDevToolsClientAdapter({
    token: initialAuth.token,
    onUnauthorized: () => {
      if (notifyUnauthorized !== undefined) {
        notifyUnauthorized();
      } else {
        pendingUnauthorized = true;
      }
    },
  });
  const appModel = Behavon.createModel(InspectorAppModel, {
    adapter,
    defaultAutoRefresh: false,
    pollIntervalMs: 1500,
    persistState: true,
    initialDeepLink,
  });

  attachPageLifecycle(window, appModel);

  const registerUnauthorized = (cb: () => void): (() => void) => {
    notifyUnauthorized = cb;
    if (pendingUnauthorized) {
      pendingUnauthorized = false;
      cb();
    }
    return () => {
      if (notifyUnauthorized === cb) {
        notifyUnauthorized = undefined;
      }
    };
  };

  createRoot(rootEl).render(
    <StrictMode>
      <StandaloneApp
        appModel={appModel}
        adapter={adapter}
        initialUnauthorized={pendingUnauthorized}
        initialStorageFailed={initialAuth.storageFailed}
        addressCleanupFailed={initialAuth.addressCleanupFailed}
        onRegisterUnauthorized={registerUnauthorized}
      />
    </StrictMode>,
  );
}
