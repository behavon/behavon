// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInspectionCollector } from "behavon/inspector";
import { buildDeepLinkUrl } from "../src/client/models/ui-persistence.js";
import { createDevToolsUiServer } from "../src/server/index.js";

const originalFetch = globalThis.fetch.bind(globalThis);

/**
 * BUG-092. Each case prepares #root, the address, the storage and fetch, and then loads a fresh copy of
 * src/client/main.tsx, so the page's own start-up code runs. All token values are made up.
 * jsdom stands in for the browser: what a real address bar shows is not checked here.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "behavon-devtools-token";
const NEW = "tok-new-AAAA1111";
const OLD = "tok-old-BBBB2222";
const OTHER = "tok-other-CCCC3333";
const MANUAL = "tok-manual-DDDD4444";
const ALL_TOKENS = [NEW, OLD, OTHER, MANUAL];

type SavedDescriptor = PropertyDescriptor | undefined;

let rootEl: HTMLDivElement;
let savedSessionStorage: SavedDescriptor;
let replaceCalls: string[];
/** window.location.href at the moment of each fetch call. */
let hrefAtFetch: string[];
let historyRefuses: boolean;
let fetchSpy: ReturnType<typeof vi.spyOn>;
let respond: () => Promise<Response>;
let realSessionStorage: Storage;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const emptySessions = (): Promise<Response> =>
  Promise.resolve(jsonResponse(200, { ok: true, sessions: [], bridgeUrls: [], activeSessionId: null }));
const unauthorized = (): Promise<Response> => Promise.resolve(jsonResponse(401, { ok: false, error: "unauthorized" }));
const never = (): Promise<Response> => new Promise<Response>(() => {});

function setAddress(url: string): void {
  window.history.replaceState(null, "", url);
  replaceCalls.length = 0;
}

/** Makes one sessionStorage method throw; localStorage keeps working. */
function breakSessionStorageMethod(method: "getItem" | "setItem" | "removeItem"): void {
  const original = Storage.prototype[method] as (this: Storage, ...args: string[]) => unknown;
  vi.spyOn(Storage.prototype, method).mockImplementation(function (this: Storage, ...args: string[]) {
    if (this === realSessionStorage) throw new DOMException("storage refused", "SecurityError");
    return original.apply(this, args) as never;
  });
}

function breakSessionStorageAccess(): void {
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    get() {
      throw new DOMException("storage refused", "SecurityError");
    },
  });
}

async function boot(): Promise<void> {
  vi.resetModules();
  await act(async () => {
    await import("../src/client/main.js");
  });
}

async function shutDown(): Promise<void> {
  const event = new Event("pagehide");
  Object.defineProperty(event, "persisted", { value: false });
  await act(async () => {
    window.dispatchEvent(event);
  });
}

function bearerOf(callIndex: number): string | undefined {
  const init = fetchSpy.mock.calls[callIndex]?.[1] as RequestInit | undefined;
  return (init?.headers as Record<string, string> | undefined)?.Authorization;
}

function notice(id: "auth-storage-notice" | "auth-address-notice"): HTMLElement | null {
  return rootEl.querySelector<HTMLElement>(`[data-testid='${id}']`);
}

function expectNoTokenShown(): void {
  for (const token of ALL_TOKENS) expect(rootEl.textContent).not.toContain(token);
}

/** Neither now nor when the first request left did the address hold a token. */
function expectAddressHasNoToken(): void {
  expect(hrefAtFetch.length).toBeGreaterThan(0);
  for (const href of [hrefAtFetch[0]!, window.location.href]) {
    for (const token of ALL_TOKENS) expect(href).not.toContain(token);
    expect(new URL(href).hash).not.toContain("token");
  }
}

beforeEach(() => {
  realSessionStorage = window.sessionStorage;
  savedSessionStorage = Object.getOwnPropertyDescriptor(window, "sessionStorage");
  realSessionStorage.clear();
  window.localStorage.clear();
  replaceCalls = [];
  hrefAtFetch = [];
  historyRefuses = false;
  const originalReplace = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((data, unused, url) => {
    replaceCalls.push(String(url));
    if (historyRefuses) throw new DOMException("history refused", "SecurityError");
    originalReplace(data, unused, url);
  });
  respond = never;
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    hrefAtFetch.push(window.location.href);
    return respond();
  });
  rootEl = document.createElement("div");
  rootEl.id = "root";
  document.body.appendChild(rootEl);
});

afterEach(async () => {
  historyRefuses = false;
  await shutDown();
  rootEl.remove();
  if (savedSessionStorage === undefined) {
    delete (window as unknown as Record<string, unknown>).sessionStorage;
  } else {
    Object.defineProperty(window, "sessionStorage", savedSessionStorage);
  }
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
  realSessionStorage.clear();
  window.localStorage.clear();
});

describe("standalone UI start-up token handling (BUG-092)", () => {
  it("control: stores the token, strips it from the address at once and sends it with the first request", async () => {
    setAddress(`/ui/?tab=timeline#token=${NEW}&keep=1`);
    await boot();

    expect(replaceCalls[0]).toBe("/ui/?tab=timeline#keep=1");
    expect(realSessionStorage.getItem(KEY)).toBe(NEW);
    expect(fetchSpy).toHaveBeenCalled();
    expect(bearerOf(0)).toBe(`Bearer ${NEW}`);
    expectAddressHasNoToken();
    expect(notice("auth-storage-notice")).toBeNull();
    expect(notice("auth-address-notice")).toBeNull();
  });

  it("control: without a token in the address it uses the stored one and start-up leaves the hash alone", async () => {
    realSessionStorage.setItem(KEY, OLD);
    setAddress("/ui/#section=1");
    await boot();

    // Start-up does not touch the address. The view's URL sync (InspectorApp syncUrl) rewrites it later.
    expect(hrefAtFetch[0]).toMatch(/\/ui\/#section=1$/);
    expect(bearerOf(0)).toBe(`Bearer ${OLD}`);
    expect(realSessionStorage.getItem(KEY)).toBe(OLD);
  });

  it("control: decodes an encoded token and removes every token key when it is repeated", async () => {
    setAddress(`/ui/#token=a%2Bb%20c&token=${OTHER}&keep=1`);
    await boot();

    expect(replaceCalls[0]).toBe("/ui/#keep=1");
    expect(realSessionStorage.getItem(KEY)).toBe("a+b c");
    expect(bearerOf(0)).toBe("Bearer a+b c");
    expectAddressHasNoToken();
  });

  it("an empty first token falls back to the stored one, and every token key still leaves the address", async () => {
    realSessionStorage.setItem(KEY, OLD);
    setAddress(`/ui/?tab=timeline#token=&token=${OTHER}&keep=1`);
    await boot();

    expect(bearerOf(0)).toBe(`Bearer ${OLD}`);
    expect(realSessionStorage.getItem(KEY)).toBe(OLD);
    expect(replaceCalls[0]).toBe("/ui/?tab=timeline#keep=1");
    expectAddressHasNoToken();
  });

  it("setItem throws: still strips the address, authenticates this page, drops the older stored token and says so", async () => {
    realSessionStorage.setItem(KEY, OLD);
    breakSessionStorageMethod("setItem");
    setAddress(`/ui/?tab=timeline#token=${NEW}&keep=1`);
    await boot();

    expect(replaceCalls[0]).toBe("/ui/?tab=timeline#keep=1");
    expectAddressHasNoToken();
    expect(bearerOf(0)).toBe(`Bearer ${NEW}`);
    expect(realSessionStorage.getItem(KEY)).toBeNull();
    expect(notice("auth-storage-notice")).not.toBeNull();
    expect(notice("auth-address-notice")).toBeNull();
    expectNoTokenShown();
  });

  it("setItem and removeItem throw: authenticates this page and says the token was not saved", async () => {
    realSessionStorage.setItem(KEY, OLD);
    breakSessionStorageMethod("setItem");
    breakSessionStorageMethod("removeItem");
    setAddress(`/ui/#token=${NEW}`);
    await boot();

    expect(bearerOf(0)).toBe(`Bearer ${NEW}`);
    expectAddressHasNoToken();
    expect(notice("auth-storage-notice")).not.toBeNull();
    expectNoTokenShown();
  });

  it("reading window.sessionStorage throws: still strips the address and authenticates this page", async () => {
    breakSessionStorageAccess();
    setAddress(`/ui/?tab=timeline#token=${NEW}&keep=1`);
    await boot();

    expect(replaceCalls[0]).toBe("/ui/?tab=timeline#keep=1");
    expectAddressHasNoToken();
    expect(bearerOf(0)).toBe(`Bearer ${NEW}`);
    expect(notice("auth-storage-notice")).not.toBeNull();
    expectNoTokenShown();
  });

  it("getItem throws: starts without a token and without a notice when the address has none", async () => {
    breakSessionStorageMethod("getItem");
    setAddress("/ui/");
    await boot();

    expect(fetchSpy).toHaveBeenCalled();
    expect(bearerOf(0)).toBeUndefined();
    expect(notice("auth-storage-notice")).toBeNull();
    expect(notice("auth-address-notice")).toBeNull();
  });

  it("replaceState throws: still stores and sends the token, and warns about the address without quoting it", async () => {
    setAddress(`/ui/#token=${NEW}`);
    historyRefuses = true;
    await boot();

    expect(replaceCalls[0]).toBe("/ui/");
    expect(realSessionStorage.getItem(KEY)).toBe(NEW);
    expect(bearerOf(0)).toBe(`Bearer ${NEW}`);
    // The address could not be changed, so the warning is what the page can still do.
    expect(window.location.href).toContain(NEW);
    expect(notice("auth-address-notice")).not.toBeNull();
    expect(notice("auth-storage-notice")).toBeNull();
    expectNoTokenShown();
    // The link the UI hands out for sharing never carries the hash.
    const shared = buildDeepLinkUrl({ tab: "timeline" });
    for (const token of ALL_TOKENS) expect(shared).not.toContain(token);
    expect(shared).not.toContain("#");
  });

  it("storage and replaceState both throw: this page is still authenticated and both notices show", async () => {
    breakSessionStorageAccess();
    setAddress(`/ui/#token=${NEW}`);
    historyRefuses = true;
    await boot();

    expect(bearerOf(0)).toBe(`Bearer ${NEW}`);
    expect(notice("auth-storage-notice")).not.toBeNull();
    expect(notice("auth-address-notice")).not.toBeNull();
    expectNoTokenShown();
  });

  it("after the first view arrives the address holds only the view's query, and no notice appears", async () => {
    // A real UI host with one live session answers the page's requests, so the view's URL sync runs.
    const collector = createInspectionCollector();
    const server = createDevToolsUiServer({ port: 0, serveStatic: false, token: NEW });
    const realFetch = originalFetch;
    try {
      const { httpUrl } = await server.start();
      server.registerCollectorSession(collector, { label: "url sync" });
      fetchSpy.mockImplementation((url: RequestInfo | URL, init?: RequestInit) => {
        hrefAtFetch.push(window.location.href);
        const target = typeof url === "string" && url.startsWith("/") ? new URL(url, httpUrl).href : url;
        return realFetch(target, init);
      });
      setAddress(`/ui/?tab=timeline#token=${NEW}&keep=1`);
      await boot();
      for (let i = 0; i < 50 && window.location.hash !== ""; i += 1) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
        });
      }

      expect(replaceCalls[0]).toBe("/ui/?tab=timeline#keep=1");
      expect(bearerOf(0)).toBe(`Bearer ${NEW}`);
      expect(window.location.pathname).toBe("/ui/");
      expect(window.location.hash).toBe("");
      expect(new URLSearchParams(window.location.search).get("tab")).toBe("timeline");
    } finally {
      await shutDown();
      collector.disconnect();
      await server.stop();
    }
    expectAddressHasNoToken();
    expect(notice("auth-storage-notice")).toBeNull();
    expect(notice("auth-address-notice")).toBeNull();
  });

  it("storage refused, then 401: the banner takes a typed token, retries with it, and a reload asks again", async () => {
    realSessionStorage.setItem(KEY, OLD);
    breakSessionStorageMethod("setItem");
    respond = unauthorized;
    setAddress(`/ui/#token=${NEW}`);
    await boot();
    await act(async () => {
      await Promise.resolve();
    });

    expect(bearerOf(0)).toBe(`Bearer ${NEW}`);
    const form = rootEl.querySelector<HTMLFormElement>("form.auth-banner");
    expect(form).not.toBeNull();

    const callsBefore = fetchSpy.mock.calls.length;
    respond = emptySessions;
    const input = form!.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, `  ${MANUAL} `);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(fetchSpy.mock.calls.length).toBeGreaterThan(callsBefore);
    expect(bearerOf(fetchSpy.mock.calls.length - 1)).toBe(`Bearer ${MANUAL}`);
    expect(rootEl.querySelector("form.auth-banner")).toBeNull();
    expect(notice("auth-storage-notice")).not.toBeNull();
    expectNoTokenShown();

    // "Reload": the address no longer has the token and nothing could be saved, so no token is sent
    // (not even the older stored one) and the banner comes back on 401.
    await shutDown();
    rootEl.replaceChildren();
    fetchSpy.mockClear();
    respond = unauthorized;
    await boot();
    await act(async () => {
      await Promise.resolve();
    });
    expect(bearerOf(0)).toBeUndefined();
    expect(rootEl.querySelector("form.auth-banner")).not.toBeNull();
  });
});
