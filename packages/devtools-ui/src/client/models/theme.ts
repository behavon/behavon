export type InspectorThemeMode = "dark" | "light" | "system";
export type ResolvedInspectorTheme = "dark" | "light";

const THEME_STORAGE_KEY = "behavon.devtools.ui.theme.v1";

export function loadThemeMode(): InspectorThemeMode {
  try {
    if (typeof window === "undefined" || !window.localStorage) return "dark";
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "dark" || raw === "light" || raw === "system") return raw;
    return "dark";
  } catch {
    return "dark";
  }
}

export function saveThemeMode(mode: InspectorThemeMode): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function resolveEffectiveTheme(mode: InspectorThemeMode): ResolvedInspectorTheme {
  if (mode === "dark" || mode === "light") return mode;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    try {
      return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    } catch {
      return "dark";
    }
  }
  return "dark";
}

export function applyThemeMode(mode: InspectorThemeMode): ResolvedInspectorTheme {
  const resolved = resolveEffectiveTheme(mode);
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.theme = resolved;
  }
  return resolved;
}

export function subscribeSystemThemeChange(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  try {
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const listener = () => onChange();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", listener);
      return () => mq.removeEventListener("change", listener);
    }
    return () => undefined;
  } catch {
    return () => undefined;
  }
}
