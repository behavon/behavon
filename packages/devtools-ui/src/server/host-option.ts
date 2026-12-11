/** True when `host` is empty or only whitespace. Passed to listen(), such a value binds every interface. */
export function isBlankHost(host: string): boolean {
  return host.trim().length === 0;
}

/** Resolves a factory `host` option: undefined means 127.0.0.1, a blank string is rejected before listen(). */
export function resolveListenHost(host: string | undefined, optionName: string): string {
  if (host === undefined) return "127.0.0.1";
  if (isBlankHost(host)) {
    throw new TypeError(
      `${optionName} must not be empty: an empty host binds every interface. Use an explicit address such as 127.0.0.1 or 0.0.0.0.`,
    );
  }
  return host;
}

// 127.0.0.0/8, ::1 and localhost. 0.0.0.0 and :: bind every interface and are not loopback.
export function isLoopbackHost(host: string): boolean {
  const normalized = host.replace(/^\[|\]$/g, "").toLowerCase();
  return normalized === "localhost" || normalized === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized);
}

/** Warning for a non-loopback bind. `httpSurface` names the token-protected HTTP routes. */
export function nonLoopbackWarning(host: string, httpSurface: string): string {
  return (
    `Warning: binding to non-loopback host '${host}'. Both the WebSocket bridge and ${httpSurface} require the API token, ` +
    "but this port speaks unencrypted HTTP and the token crosses the network in plain text. " +
    "Use it only on a trusted network; to reach another machine over an untrusted one, use --peer-listen/--peer-connect (encrypted)."
  );
}
