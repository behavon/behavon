import { describe, expect, it } from "vitest";
import { computePeerPairingSas, parsePeerPairingUri } from "../../src/inspector.js";
import {
  createPeerSecretInternal,
  formatPeerPairingUri,
  pairingAddressFor,
} from "../../src/internal/devtools-peer-pairing.js";

describe("FEAT-025: pairing URI, secret and comparison code", () => {
  it("makes 256-bit secrets", () => {
    const secret = createPeerSecretInternal();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(createPeerSecretInternal()).not.toBe(secret);
  });

  it("round-trips a pairing URI and derives the /peer-pair and /peer URLs", () => {
    const uri = formatPeerPairingUri({ url: "ws://192.168.1.10:9230/peer", secret: "s".repeat(43), expiresAt: 1234 });
    const parsed = parsePeerPairingUri(uri);
    expect(parsed.secret).toBe("s".repeat(43));
    expect(parsed.expiresAt).toBe(1234);
    expect(parsed.peerUrl).toBe("ws://192.168.1.10:9230/peer");
    expect(parsed.pairUrl).toBe("ws://192.168.1.10:9230/peer-pair");
  });

  it("rejects malformed URIs", () => {
    expect(() => parsePeerPairingUri("https://example.com")).toThrow();
    expect(() => parsePeerPairingUri("behavon-peer-pair:?url=ws://h:1/peer&exp=1")).toThrow();
    expect(() => parsePeerPairingUri("behavon-peer-pair:?url=http://h:1/peer&secret=x&exp=1")).toThrow();
  });

  it("will not advertise a wildcard listen address", () => {
    expect(() => pairingAddressFor("ws://0.0.0.0:9230/peer", undefined)).toThrow(/all addresses/);
    expect(pairingAddressFor("ws://0.0.0.0:9230/peer", "ws://10.0.0.5:9230/peer")).toBe("ws://10.0.0.5:9230/peer");
    expect(pairingAddressFor("ws://127.0.0.1:9230/peer", undefined)).toBe("ws://127.0.0.1:9230/peer");
  });

  it("gives both sides the same six-digit code for the same key", () => {
    const sas = computePeerPairingSas("token-a");
    expect(sas).toMatch(/^\d{3} \d{3}$/);
    expect(computePeerPairingSas("token-a")).toBe(sas);
    expect(computePeerPairingSas("token-b")).not.toBe(sas);
  });
});
