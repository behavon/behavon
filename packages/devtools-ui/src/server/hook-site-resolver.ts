import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  TraceMap,
  originalPositionFor,
  sourceContentFor,
  traceSegment,
} from "@jridgewell/trace-mapping";

export interface ParsedStackFrame {
  readonly fn: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

export interface ResolveHookSitesOptions {
  readonly sharedSiteIndices?: readonly number[];
  /** Recorded WebSocket Origin header for the live session, if any. */
  readonly allowedOrigin?: string;
  /** Separates assets and resolved stacks belonging to different live sessions. */
  readonly cacheScope?: string;
}

interface HookLocation {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly origin?: string;
}

interface ResolvedSites {
  readonly names: readonly (string | null)[];
  readonly locations: readonly (HookLocation | null)[];
}

export interface HookSiteResolver {
  resolveSites(stacks: readonly (string | null)[], options?: ResolveHookSitesOptions): Promise<ResolvedSites>;
  resolveStacks(
    stacks: readonly (string | null)[],
    options?: ResolveHookSitesOptions,
  ): Promise<readonly (string | null)[]>;
  clearCache(): void;
}

const MAX_ASSET_BYTES = 16 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 3000;
const MAX_SCRIPT_CACHE_ENTRIES = 128;
const MAX_SOURCE_CACHE_ENTRIES = 128;
const MAX_RESOLVED_CACHE_ENTRIES = 256;
const MAX_HOOK_NAME_LENGTH = 80;

const VALID_HOOK_NAME_RE =
  /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*(?:\.[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*)*$/u;
const WINDOWS_RESERVED_DEVICE_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

function lruGet<K, V>(cache: Map<K, V>, key: K): V | undefined {
  if (!cache.has(key)) return undefined;
  const value = cache.get(key)!;
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function lruSet<K, V>(cache: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= maxSize) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

/** Parses one stack trace line in V8, SpiderMonkey (Firefox), or JavaScriptCore (Safari) format. */
export function parseStackFrame(rawLine: string): ParsedStackFrame | undefined {
  const line = rawLine.trim();
  if (line.length === 0) return undefined;
  const tail = /^(.*?):(\d+):(\d+)\)?$/.exec(line);
  if (tail === null) return undefined;
  let head = tail[1]!;
  const lineNo = Number(tail[2]);
  const column = Number(tail[3]);
  if (!Number.isSafeInteger(lineNo) || lineNo < 1 || !Number.isSafeInteger(column) || column < 1) {
    return undefined;
  }

  let fn = "";
  let file = "";
  if (head.startsWith("at ")) {
    head = head.slice(3);
    if (/(?:^|\()node:|eval at |<anonymous>|wasm:\/\/|\[native code\]/.test(head)) {
      return undefined;
    }
    const start = head.search(/(?:[a-zA-Z][a-zA-Z0-9+.-]*:\/\/|[a-zA-Z]:[\\/]|\\\\|\/)/);
    if (start < 0) return undefined;
    file = head.slice(start);
    fn = head.slice(0, start).replace(/\s*\($/, "").trim();
  } else {
    // SpiderMonkey / JSC: "fn@url" or "foo/<@url" or anonymous "@url" or Safari "@-less" "url"
    const schemeOrPath = head.search(/@(?:[a-zA-Z][a-zA-Z0-9+.-]*:\/\/|[a-zA-Z]:[\\/]|\\\\|\/)/);
    if (schemeOrPath >= 0) {
      fn = head.slice(0, schemeOrPath).trim();
      file = head.slice(schemeOrPath + 1);
    } else if (/^(?:[a-zA-Z][a-zA-Z0-9+.-]*:\/\/|[a-zA-Z]:[\\/]|\/)/.test(head)) {
      file = head;
    } else {
      const at = head.lastIndexOf("@");
      if (at < 0) return undefined;
      fn = head.slice(0, at).trim();
      file = head.slice(at + 1);
    }
    if (/(?:^node:|^wasm:\/\/|<anonymous>|\[native code\])/.test(file)) {
      return undefined;
    }
  }

  if (file.length === 0) return undefined;
  return { fn, file, line: lineNo, column };
}

function hasUnsafeWindowsPath(rawPath: string): boolean {
  if (rawPath.includes("\0") || rawPath.includes("\r") || rawPath.includes("\n")) return true;
  if (rawPath.startsWith("\\\\") || rawPath.startsWith("//")) return true;
  if (/^\\\\\?\\UNC\\/i.test(rawPath)) return true;
  const segments = rawPath.split(/[\\/]+/);
  for (const seg of segments) {
    if (seg.length > 0 && WINDOWS_RESERVED_DEVICE_RE.test(seg)) return true;
  }
  return false;
}

function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "::1" || lower === "[::1]";
}

function fileUrlToSafeLocalPath(fileOrUrl: string): string | undefined {
  let candidate: string;
  if (fileOrUrl.startsWith("file://")) {
    try {
      const parsed = new URL(fileOrUrl);
      if (parsed.hostname.length > 0 && parsed.hostname.toLowerCase() !== "localhost") {
        // Reject UNC file://server/share/... before touching the filesystem.
        return undefined;
      }
      parsed.search = "";
      parsed.hash = "";
      candidate = fileURLToPath(parsed);
    } catch {
      return undefined;
    }
  } else if (/^[a-zA-Z]:[\\/]/.test(fileOrUrl) || fileOrUrl.startsWith("/")) {
    // Strip query/hash only if present on a path-like string
    candidate = fileOrUrl.replace(/[?#].*$/, "");
  } else {
    return undefined;
  }
  if (hasUnsafeWindowsPath(candidate)) return undefined;
  return candidate;
}

async function readSafeLocalFile(localPath: string): Promise<string | undefined> {
  if (hasUnsafeWindowsPath(localPath)) return undefined;
  try {
    const resolved = await fs.realpath(localPath);
    if (hasUnsafeWindowsPath(resolved)) return undefined;
    const stat = await fs.stat(resolved);
    if (!stat.isFile() || stat.size > MAX_ASSET_BYTES) return undefined;
    return await fs.readFile(resolved, "utf8");
  } catch {
    return undefined;
  }
}

async function fetchSafeHttpAsset(
  rawUrl: string,
  allowedOrigin?: string,
): Promise<{ readonly text: string; readonly sourceMapHeader?: string } | undefined> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
  if (parsed.username.length > 0 || parsed.password.length > 0) return undefined;
  const originAllowed = allowedOrigin !== undefined && parsed.origin === allowedOrigin;
  if (allowedOrigin !== undefined ? !originAllowed : !isLoopbackHostname(parsed.hostname)) return undefined;

  try {
    const response = await fetch(parsed.href, {
      redirect: "error",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return undefined;
    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_ASSET_BYTES) return undefined;
    const sourceMapHeader = response.headers.get("sourcemap") ?? response.headers.get("x-sourcemap") ?? undefined;

    if (response.body === null) {
      const text = await response.text();
      if (Buffer.byteLength(text, "utf8") > MAX_ASSET_BYTES) return undefined;
      return { text, ...(sourceMapHeader ? { sourceMapHeader } : {}) };
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value !== undefined) {
          total += value.byteLength;
          if (total > MAX_ASSET_BYTES) {
            await reader.cancel().catch(() => undefined);
            return undefined;
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }
    const text = Buffer.concat(chunks, total).toString("utf8");
    return { text, ...(sourceMapHeader ? { sourceMapHeader } : {}) };
  } catch {
    return undefined;
  }
}

function decodeInlineDataSourceMap(dataUrl: string): string | undefined {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return undefined;
  const meta = dataUrl.slice(5, comma).toLowerCase();
  const body = dataUrl.slice(comma + 1);
  if (body.length > MAX_ASSET_BYTES * 2) return undefined;
  try {
    if (meta.includes(";base64")) {
      const buf = Buffer.from(body, "base64");
      if (buf.byteLength > MAX_ASSET_BYTES) return undefined;
      return buf.toString("utf8");
    }
    const decoded = decodeURIComponent(body);
    if (Buffer.byteLength(decoded, "utf8") > MAX_ASSET_BYTES) return undefined;
    return decoded;
  } catch {
    return undefined;
  }
}

function extractSourceMappingUrl(scriptText: string): string | undefined {
  let last: string | undefined;
  const re = /\/\/[#@]\s*sourceMappingURL=(\S+)\s*$/gm;
  let match: RegExpExecArray | null;
  while ((match = re.exec(scriptText)) !== null) {
    last = match[1];
  }
  return last;
}

// ---------- Binding scanner (masks comments & strings, handles TS types & destructuring) ----------

function maskStringsAndComments(source: string): string {
  const chars = source.split("");
  const len = chars.length;
  let i = 0;
  while (i < len) {
    const ch = chars[i]!;
    const next = chars[i + 1];
    if (ch === "/" && next === "/") {
      chars[i] = " ";
      chars[i + 1] = " ";
      i += 2;
      while (i < len && chars[i] !== "\n") {
        chars[i] = " ";
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      chars[i] = " ";
      chars[i + 1] = " ";
      i += 2;
      while (i < len) {
        if (chars[i] === "*" && chars[i + 1] === "/") {
          chars[i] = " ";
          chars[i + 1] = " ";
          i += 2;
          break;
        }
        if (chars[i] !== "\n") chars[i] = " ";
        i += 1;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      chars[i] = " ";
      i += 1;
      while (i < len) {
        const cur = chars[i]!;
        if (cur === "\\") {
          if (chars[i] !== "\n") chars[i] = " ";
          i += 1;
          if (i < len && chars[i] !== "\n") chars[i] = " ";
          i += 1;
          continue;
        }
        if (cur === quote) {
          chars[i] = " ";
          i += 1;
          break;
        }
        if (cur !== "\n") chars[i] = " ";
        i += 1;
      }
      continue;
    }
    i += 1;
  }
  return chars.join("");
}

function offsetOf(text: string, line: number, column: number): number {
  let offset = 0;
  for (let i = 1; i < line; i += 1) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return -1;
    offset = next + 1;
  }
  return offset + column - 1;
}

function lineColumnOf(text: string, offset: number): { readonly line: number; readonly column: number } {
  let line = 1;
  let last = -1;
  for (let i = text.indexOf("\n"); i >= 0 && i < offset; i = text.indexOf("\n", i + 1)) {
    line += 1;
    last = i;
  }
  return { line, column: offset - last };
}

interface BoundIdent {
  readonly name: string;
  readonly offset: number;
}

interface BindingMatch {
  readonly shape: "identifier" | "array" | "object";
  readonly names: readonly (BoundIdent | undefined)[];
}

function stripDefaultAtDepthZero(raw: string): string {
  let depth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === "[" || ch === "{" || ch === "(") depth += 1;
    else if (ch === "]" || ch === "}" || ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "=" && depth === 0) return raw.slice(0, i);
  }
  return raw;
}

function firstBoundInPattern(pattern: string, baseOffset: number): BoundIdent | undefined {
  const lead = pattern.length - pattern.trimStart().length;
  const trimmed = pattern.trim();
  const offset = baseOffset + lead;
  if (trimmed.length === 0) return undefined;

  if (trimmed.startsWith("...")) {
    return firstBoundInPattern(trimmed.slice(3), offset + 3);
  }

  if (trimmed.startsWith("[")) {
    const close = trimmed.lastIndexOf("]");
    if (close <= 0) return undefined;
    const inner = trimmed.slice(1, close);
    let depth = 0;
    let elemStart = 0;
    for (let k = 0; k <= inner.length; k += 1) {
      const ch = inner[k];
      if (k < inner.length) {
        if (ch === "[" || ch === "{" || ch === "(") depth += 1;
        else if (ch === "]" || ch === "}" || ch === ")") depth = Math.max(0, depth - 1);
      }
      if (k === inner.length || (ch === "," && depth === 0)) {
        const piece = stripDefaultAtDepthZero(inner.slice(elemStart, k));
        const found = firstBoundInPattern(piece, offset + 1 + elemStart);
        if (found !== undefined) return found;
        elemStart = k + 1;
      }
    }
    return undefined;
  }

  if (trimmed.startsWith("{")) {
    const close = trimmed.lastIndexOf("}");
    if (close <= 0) return undefined;
    const inner = trimmed.slice(1, close);
    let depth = 0;
    let elemStart = 0;
    for (let k = 0; k <= inner.length; k += 1) {
      const ch = inner[k];
      if (k < inner.length) {
        if (ch === "[" || ch === "{" || ch === "(") depth += 1;
        else if (ch === "]" || ch === "}" || ch === ")") depth = Math.max(0, depth - 1);
      }
      if (k === inner.length || (ch === "," && depth === 0)) {
        const rawElem = inner.slice(elemStart, k);
        const piece = stripDefaultAtDepthZero(rawElem);
        // Find top-level `:` for `key: local` or `[KEY]: local`
        let colonIdx = -1;
        let d = 0;
        for (let j = 0; j < piece.length; j += 1) {
          const c = piece[j]!;
          if (c === "[" || c === "{" || c === "(") d += 1;
          else if (c === "]" || c === "}" || c === ")") d = Math.max(0, d - 1);
          else if (c === ":" && d === 0) {
            colonIdx = j;
            break;
          }
        }
        const target = colonIdx >= 0 ? piece.slice(colonIdx + 1) : piece;
        const targetOffset = offset + 1 + elemStart + (colonIdx >= 0 ? colonIdx + 1 : 0);
        const found = firstBoundInPattern(target, targetOffset);
        if (found !== undefined) return found;
        elemStart = k + 1;
      }
    }
    return undefined;
  }

  // Plain identifier or member chain (e.g. `items`, `bag.items`, `this.count`)
  if (VALID_HOOK_NAME_RE.test(trimmed)) {
    return { name: trimmed, offset };
  }
  return undefined;
}

/**
 * Looks left of `offset` in `maskedText` (same length as `originalText`, with strings/comments masked)
 * for a variable declaration (`const|let|var <pattern> [: Type] = <call>`) or assignment (`lhs = <call>`).
 */
export function extractBindingBefore(originalText: string, maskedText: string, offset: number): BindingMatch | undefined {
  if (offset <= 0 || offset > maskedText.length) return undefined;
  let i = offset - 1;
  // Walk left over callee (`Behavon.`, `a.b.`), optional type arguments or whitespace.
  while (i >= 0 && /[\w$.\s]/.test(maskedText[i]!)) i -= 1;
  if (i < 0 || maskedText[i] !== "=") return undefined;
  if (i > 0 && /[=!<>+\-*/%&|^?]/.test(maskedText[i - 1]!)) return undefined; // ==, >=, +=, ??=
  const equals = i;

  let depth = 0;
  let start = -1;
  for (i = equals - 1; i >= 0; i -= 1) {
    const ch = maskedText[i]!;
    // Treat `=>` as a 2-char arrow token, NOT a closing angle bracket `>`.
    if (ch === ">" && i > 0 && maskedText[i - 1] === "=") {
      i -= 1;
      continue;
    }
    if (ch === ")" || ch === "]" || ch === "}" || ch === ">") {
      depth += 1;
    } else if (ch === "(" || ch === "[" || ch === "{" || ch === "<") {
      if (depth === 0) {
        if (ch === "(" || ch === "{") {
          start = i + 1;
          break;
        }
        return undefined;
      }
      depth -= 1;
    } else if (depth === 0) {
      if (ch === "," || ch === ";") {
        start = i + 1;
        break;
      }
      const slice = maskedText.slice(Math.max(0, i - 6), i + 1);
      const kw = /(?:^|[^\w$])(const|let|var)$/.exec(slice);
      if (kw !== null && (/[\s[{]/.test(maskedText[i + 1] ?? ""))) {
        start = i + 1;
        break;
      }
    }
  }
  if (start < 0) start = 0;

  let rawPattern = originalText.slice(start, equals);
  let maskedPattern = maskedText.slice(start, equals);

  // Strip TypeScript type annotation: first `:` outside brackets/arrows.
  depth = 0;
  for (let k = 0; k < maskedPattern.length; k += 1) {
    const ch = maskedPattern[k]!;
    if (ch === "=" && maskedPattern[k + 1] === ">") {
      k += 1;
      continue;
    }
    if (ch === "[" || ch === "{" || ch === "(" || ch === "<") depth += 1;
    else if (ch === "]" || ch === "}" || ch === ")" || ch === ">") depth = Math.max(0, depth - 1);
    else if (ch === ":" && depth === 0) {
      rawPattern = rawPattern.slice(0, k);
      maskedPattern = maskedPattern.slice(0, k);
      break;
    }
  }

  const trimmed = rawPattern.trim();
  if (trimmed.length === 0) return undefined;

  let shape: BindingMatch["shape"] = "identifier";
  if (trimmed.startsWith("[")) shape = "array";
  else if (trimmed.startsWith("{")) shape = "object";

  const first = firstBoundInPattern(maskedPattern, start);
  if (first === undefined) return undefined;
  // Read the actual identifier text from originalText at first.offset
  const actualName = originalText.slice(first.offset, first.offset + first.name.length);
  if (!VALID_HOOK_NAME_RE.test(actualName)) return undefined;
  return { shape, names: [{ name: actualName, offset: first.offset }] };
}

function readIdentAt(text: string, offset: number): string | undefined {
  if (offset < 0 || offset >= text.length) return undefined;
  const slice = text.slice(offset, offset + 200);
  const ident = /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/u.exec(slice);
  if (ident !== null) return ident[0];
  const open = slice[0];
  if (open === "[" || open === "{") {
    let depth = 0;
    let end = -1;
    for (let k = 0; k < slice.length; k += 1) {
      const ch = slice[k]!;
      if (ch === "[" || ch === "{" || ch === "(") depth += 1;
      else if (ch === "]" || ch === "}" || ch === ")") {
        depth -= 1;
        if (depth === 0) {
          end = k;
          break;
        }
      }
    }
    if (end > 0) {
      const sub = slice.slice(0, end + 1);
      const found = firstBoundInPattern(maskStringsAndComments(sub), 0);
      return found?.name;
    }
  }
  return undefined;
}

function sanitizeHookName(raw: string | undefined | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_HOOK_NAME_LENGTH) return null;
  if (!VALID_HOOK_NAME_RE.test(trimmed)) return null;
  return trimmed;
}

function extractCustomHookFnName(rawFn: string | undefined | null): string | undefined {
  if (typeof rawFn !== "string" || rawFn.length === 0) return undefined;
  // Handle V8 "Object.useCounter [as ...]", "async useCounter", Firefox "useCounter/<"
  const cleaned = rawFn
    .replace(/^async\s+/, "")
    .replace(/\s+\[as\s+[^\]]+\]$/, "")
    .replace(/\/<$/, "")
    .trim();
  const lastDot = cleaned.lastIndexOf(".");
  const candidate = lastDot >= 0 ? cleaned.slice(lastDot + 1) : cleaned;
  const safe = sanitizeHookName(candidate);
  return safe ?? undefined;
}

interface CachedScript {
  readonly text?: string;
  readonly masked?: string;
  readonly tracer?: TraceMap;
}

interface ResolvedFrame extends ParsedStackFrame {
  readonly script: CachedScript;
  readonly original?: {
    readonly source: string;
    readonly line: number;
    readonly column: number;
    readonly name: string | null;
    readonly content?: string;
    readonly masked?: string;
  };
}

function isLineLikelyMinified(text: string, lineNumber: number): boolean {
  const start = offsetOf(text, lineNumber, 1);
  if (start < 0) return false;
  const nl = text.indexOf("\n", start);
  const lineLen = (nl < 0 ? text.length : nl) - start;
  return lineLen > 300;
}

export function createHookSiteResolver(): HookSiteResolver {
  const scriptCache = new Map<string, CachedScript>();
  const sourceTextCache = new Map<string, { readonly text?: string; readonly masked?: string }>();
  const resolvedStacksCache = new Map<string, ResolvedSites>();

  async function loadSourceContent(
    tracer: TraceMap,
    source: string,
    allowedOrigin?: string,
    cacheScope?: string,
  ): Promise<{ readonly text?: string; readonly masked?: string }> {
    const embedded = sourceContentFor(tracer, source);
    if (embedded !== null) {
      const key = JSON.stringify([cacheScope, "inline", source]);
      const cached = lruGet(sourceTextCache, key);
      if (cached?.text === embedded) return cached;
      const entry = { text: embedded, masked: maskStringsAndComments(embedded) };
      lruSet(sourceTextCache, key, entry, MAX_SOURCE_CACHE_ENTRIES);
      return entry;
    }

    const cacheKey = JSON.stringify([cacheScope, allowedOrigin, source]);
    const cached = lruGet(sourceTextCache, cacheKey);
    if (cached !== undefined) return cached;

    let text: string | undefined;
    const localPath = fileUrlToSafeLocalPath(source);
    if (localPath !== undefined && allowedOrigin === undefined) {
      text = await readSafeLocalFile(localPath);
    } else if (source.startsWith("http://") || source.startsWith("https://")) {
      const fetched = await fetchSafeHttpAsset(source, allowedOrigin);
      text = fetched?.text;
    }

    const entry = text !== undefined ? { text, masked: maskStringsAndComments(text) } : {};
    lruSet(sourceTextCache, cacheKey, entry, MAX_SOURCE_CACHE_ENTRIES);
    return entry;
  }

  async function loadScript(file: string, allowedOrigin?: string, cacheScope?: string): Promise<CachedScript> {
    const cacheKey = JSON.stringify([cacheScope, allowedOrigin, file]);
    const cached = lruGet(scriptCache, cacheKey);
    if (cached !== undefined) return cached;

    let text: string | undefined;
    let sourceMapHeader: string | undefined;
    let baseUrl: string | undefined;

    const localPath = fileUrlToSafeLocalPath(file);
    if (localPath !== undefined && allowedOrigin === undefined) {
      text = await readSafeLocalFile(localPath);
      if (text !== undefined) {
        try {
          baseUrl = pathToFileURL(localPath).href;
        } catch {
          baseUrl = undefined;
        }
      }
    } else if (file.startsWith("http://") || file.startsWith("https://")) {
      const fetched = await fetchSafeHttpAsset(file, allowedOrigin);
      if (fetched !== undefined) {
        text = fetched.text;
        sourceMapHeader = fetched.sourceMapHeader;
        baseUrl = file;
      }
    }

    if (text === undefined) {
      const empty: CachedScript = {};
      lruSet(scriptCache, cacheKey, empty, MAX_SCRIPT_CACHE_ENTRIES);
      return empty;
    }

    let tracer: TraceMap | undefined;
    const mapUrl = extractSourceMappingUrl(text) ?? sourceMapHeader;
    if (mapUrl !== undefined) {
      let mapJson: string | undefined;
      let resolvedMapUrl = baseUrl;
      if (mapUrl.startsWith("data:")) {
        mapJson = decodeInlineDataSourceMap(mapUrl);
      } else if (baseUrl !== undefined) {
        try {
          const fullMapUrl = new URL(mapUrl, baseUrl).href;
          resolvedMapUrl = fullMapUrl;
          const mapLocalPath = fileUrlToSafeLocalPath(fullMapUrl);
          if (mapLocalPath !== undefined && allowedOrigin === undefined && localPath !== undefined) {
            mapJson = await readSafeLocalFile(mapLocalPath);
          } else if (fullMapUrl.startsWith("http://") || fullMapUrl.startsWith("https://")) {
            const fetchedMap = await fetchSafeHttpAsset(fullMapUrl, allowedOrigin);
            mapJson = fetchedMap?.text;
          }
        } catch {
          mapJson = undefined;
        }
      }
      if (mapJson !== undefined) {
        try {
          tracer = new TraceMap(JSON.parse(mapJson), resolvedMapUrl);
        } catch {
          tracer = undefined;
        }
      }
    }

    const entry: CachedScript = {
      text,
      masked: maskStringsAndComments(text),
      ...(tracer !== undefined ? { tracer } : {}),
    };
    lruSet(scriptCache, cacheKey, entry, MAX_SCRIPT_CACHE_ENTRIES);
    return entry;
  }

  async function resolveFrame(frame: ParsedStackFrame, allowedOrigin?: string, cacheScope?: string): Promise<ResolvedFrame> {
    const script = await loadScript(frame.file, allowedOrigin, cacheScope);
    if (script.tracer === undefined) {
      return { ...frame, script };
    }
    const pos = originalPositionFor(script.tracer, {
      line: frame.line,
      column: frame.column - 1,
    });
    if (pos.source === null || pos.line === null || pos.column === null) {
      return { ...frame, script };
    }
    const contentEntry = await loadSourceContent(script.tracer, pos.source, allowedOrigin, cacheScope);
    return {
      ...frame,
      script,
      original: {
        source: pos.source,
        line: pos.line,
        column: pos.column + 1,
        name: pos.name,
        ...(contentEntry.text !== undefined ? { content: contentEntry.text, masked: contentEntry.masked } : {}),
      },
    };
  }

  async function extractFrameLabel(frame: ResolvedFrame, allowedOrigin?: string, cacheScope?: string): Promise<string | undefined> {
    const { text, masked, tracer } = frame.script;
    if (text === undefined || masked === undefined) return undefined;

    const genOffset = offsetOf(text, frame.line, frame.column);
    const genBinding = genOffset >= 0 ? extractBindingBefore(text, masked, genOffset) : undefined;

    if (tracer === undefined) {
      const candidate = genBinding?.names[0]?.name;
      if (candidate === undefined) return undefined;
      if (candidate.length === 1 && isLineLikelyMinified(text, frame.line)) return undefined;
      return sanitizeHookName(candidate) ?? undefined;
    }

    if (genBinding !== undefined && genBinding.names[0] !== undefined) {
      const ident = genBinding.names[0];
      const lc = lineColumnOf(text, ident.offset);
      const seg = traceSegment(tracer, lc.line - 1, lc.column - 1);
      if (seg !== null && seg[0] === lc.column - 1 && seg.length >= 4) {
        if (seg.length === 5) {
          const mappedName = tracer.names[seg[4]!];
          const safe = sanitizeHookName(mappedName);
          if (safe !== null) return safe;
        }
        const source = tracer.resolvedSources[seg[1]!];
        if (typeof source === "string") {
          const origEntry = await loadSourceContent(tracer, source, allowedOrigin, cacheScope);
          if (origEntry.text !== undefined) {
            const origOffset = offsetOf(origEntry.text, seg[2]! + 1, seg[3]! + 1);
            const origName = readIdentAt(origEntry.text, origOffset);
            const safe = sanitizeHookName(origName);
            if (safe !== null) return safe;
          }
        }
      }
    }

    // Fallback: extract binding directly from original source when available
    if (frame.original?.content !== undefined && frame.original.masked !== undefined) {
      const origOffset = offsetOf(frame.original.content, frame.original.line, frame.original.column);
      const origBinding = origOffset >= 0
        ? extractBindingBefore(frame.original.content, frame.original.masked, origOffset)
        : undefined;
      const safe = sanitizeHookName(origBinding?.names[0]?.name);
      if (safe !== null) return safe;
    }

    return undefined;
  }

  function buildRuntimeMatcher(frame0: ResolvedFrame): (frame: ResolvedFrame) => boolean {
    const frame0Source = frame0.original?.source ?? frame0.file;
    const normalized = frame0Source.replaceAll("\\", "/");
    // Monorepo unbundled source: only treat src/index.{ts,js} and src/internal/ as runtime frames,
    // never the repo root (so examples/ and tests/ are user frames).
    if (/\/src\/index\.[jt]s$/i.test(normalized)) {
      const srcDir = normalized.slice(0, normalized.lastIndexOf("/") + 1);
      const internalDir = `${srcDir}internal/`;
      return (candidate: ResolvedFrame) => {
        const src = (candidate.original?.source ?? candidate.file).replaceAll("\\", "/");
        return src === normalized || src.startsWith(internalDir);
      };
    }

    const runtimeRoot = frame0.original !== undefined
      ? frame0.original.source.slice(0, frame0.original.source.lastIndexOf("/") + 1)
      : undefined;
    return (candidate: ResolvedFrame) =>
      candidate.file === frame0.file
      && (runtimeRoot === undefined
        ? true
        : candidate.original !== undefined && candidate.original.source.startsWith(runtimeRoot));
  }

  function isUseRulesInternalEffect(runtimeFrames: readonly ResolvedFrame[]): boolean {
    let sawUseRules = false;
    let sawUseEffect = false;
    for (const frame of runtimeFrames) {
      const fnName = frame.original?.name ?? frame.fn;
      if (/\buseRules\b/.test(fnName)) sawUseRules = true;
      if (/\buseEffect\b/.test(fnName)) sawUseEffect = true;
    }
    return sawUseRules && sawUseEffect;
  }

  function sourceLocation(frame: ResolvedFrame, allowedOrigin?: string): HookLocation | null {
    if (frame.script.text === undefined || (frame.script.tracer && !frame.original)) return null;
    const { line, column } = frame.original ?? frame;
    if (![line, column].every(value => Number.isInteger(value) && value > 0 && value <= 10_000_000)) return null;
    const source = frame.original?.source ?? frame.file;
    const local = fileUrlToSafeLocalPath(source);
    if (local) {
      if (/[\x00-\x1f"<>|*?]/.test(local)) return null;
      if (allowedOrigin !== undefined || !path.isAbsolute(local) || !fileUrlToSafeLocalPath(frame.file)) return null;
      return Object.freeze({ file: local, line, column });
    }
    try {
      const url = new URL(source);
      if (!["http:", "https:"].includes(url.protocol) || url.origin !== new URL(frame.file).origin) return null;
      if (allowedOrigin !== undefined && url.origin !== allowedOrigin) return null;
      const file = decodeURIComponent(url.pathname.slice(1));
      if (!file || /[\x00-\x1f"<>|*?]/.test(file) || hasUnsafeWindowsPath(file) || file.startsWith("@fs/") || /[\\:]/.test(file) || file.split("/").some(part => !part || part === "..")) return null;
      return Object.freeze({ file, line, column, origin: url.origin });
    } catch {
      return null;
    }
  }

  async function resolveOneStack(stack: string | null, locations: (HookLocation | null)[], allowedOrigin?: string, cacheScope?: string): Promise<string | null> {
    locations.push(null);
    if (typeof stack !== "string" || stack.length === 0) return null;
    const parsed = stack
      .split("\n")
      .map(parseStackFrame)
      .filter((f): f is ParsedStackFrame => f !== undefined);
    if (parsed.length === 0) return null;

    const resolved: ResolvedFrame[] = [];
    for (const frame of parsed) {
      resolved.push(await resolveFrame(frame, allowedOrigin, cacheScope));
    }

    const isRuntime = buildRuntimeMatcher(resolved[0]!);
    let first = 0;
    while (first < resolved.length && isRuntime(resolved[first]!)) first += 1;
    let last = first;
    while (last < resolved.length && !isRuntime(resolved[last]!)) last += 1;

    const runtimePrefix = resolved.slice(0, first);

    const user = resolved.slice(first, last);
    if (user.length === 0 || last === resolved.length) return null;

    locations[locations.length - 1] = sourceLocation(user[0]!, allowedOrigin);
    if (isUseRulesInternalEffect(runtimePrefix)) return null;
    // Minification can erase useEffect's name. Both useRules slots share the same call site.
    const current = locations.at(-1);
    const previous = locations.at(-2);
    if (current && previous && current.file === previous.file && current.origin === previous.origin &&
        current.line === previous.line && current.column === previous.column &&
        runtimePrefix.some(frame => /\buseRules\b/.test(frame.fn))) return null;

    // Extract labels for each user frame (innermost -> outermost), then reverse to outer -> inner.
    const innerToOuter: (string | undefined)[] = [];
    for (const uFrame of user) {
      innerToOuter.push(await extractFrameLabel(uFrame, allowedOrigin, cacheScope));
    }

    const outerToInner = innerToOuter.slice().reverse();
    const outerFrames = user.slice().reverse();
    if (outerToInner.every((part) => part === undefined)) return null;

    const parts: string[] = [];
    for (let idx = 0; idx < outerToInner.length; idx += 1) {
      const label = outerToInner[idx];
      if (label !== undefined) {
        parts.push(label);
      } else if (idx === 0 && outerFrames.length > 1) {
        // Unbound outer custom Hook call: use the custom Hook's function name instead of "?"
        const customHookFrame = outerFrames[1]!;
        const fnName = extractCustomHookFnName(customHookFrame.original?.name ?? customHookFrame.fn);
        if (fnName !== undefined) {
          parts.push(fnName);
        }
      }
    }

    if (parts.length === 0) return null;
    return sanitizeHookName(parts.join("."));
  }

  return {
    async resolveStacks(stacks, options) {
      return (await this.resolveSites(stacks, options)).names;
    },
    async resolveSites(
      stacks: readonly (string | null)[],
      options?: ResolveHookSitesOptions,
    ): Promise<ResolvedSites> {
      const allowedOrigin = options?.allowedOrigin;
      const shared = options?.sharedSiteIndices;
      const cacheKey = JSON.stringify([options?.cacheScope, allowedOrigin, shared, stacks]);
      const cached = lruGet(resolvedStacksCache, cacheKey);
      if (cached !== undefined) return cached;

      const names: (string | null)[] = [];
      const locations: (HookLocation | null)[] = [];
      let nextShared = 0;
      for (const stack of stacks) {
        if (stack === null && shared?.[nextShared] === names.length) {
          nextShared++;
          names.push(null);
          locations.push(locations.at(-1) ?? null);
          continue;
        }
        names.push(await resolveOneStack(stack, locations, allowedOrigin, options?.cacheScope));
      }
      const frozen = Object.freeze({ names: Object.freeze(names), locations: Object.freeze(locations) });
      lruSet(resolvedStacksCache, cacheKey, frozen, MAX_RESOLVED_CACHE_ENTRIES);
      return frozen;
    },
    clearCache(): void {
      scriptCache.clear();
      sourceTextCache.clear();
      resolvedStacksCache.clear();
    },
  };
}
