import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { preparePeerConnectUrl } from "behavon/inspector";
import { forgetPeerKey, loadPeerKey, peerKeyId, planPeerFromCli, savePeerKey } from "../src/server/peer-keys.js";

describe("BUG-146: peer key id and missing-key error", () => {
  let dir: string;
  const previous = process.env.BEHAVON_DEVTOOLS_CONFIG_DIR;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "behavon-peer-keys-"));
    process.env.BEHAVON_DEVTOOLS_CONFIG_DIR = dir;
  });
  afterEach(async () => {
    if (previous === undefined) delete process.env.BEHAVON_DEVTOOLS_CONFIG_DIR;
    else process.env.BEHAVON_DEVTOOLS_CONFIG_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  });

  const base = {
    role: "consumer",
    listen: undefined,
    token: undefined,
    label: undefined,
    defaultListenPort: 9230,
    pair: false,
    pairUri: undefined,
    advertise: undefined,
    forget: false,
  } as const;

  it("the key id follows the dial URL rule (preparePeerConnectUrl)", () => {
    for (const remoteUrl of [
      "ws://h:9300",
      "ws://h:9300/",
      "ws://h:9300/peer",
      "ws://h:9300/peer?token=x",
      "ws://h:9300/peer?tokenId=y&token=x",
      "ws://h:9300/peer/",
      "wss://h:9300/a?b=1&token=x",
    ]) {
      expect(peerKeyId({ mode: "consumer-connect", remoteUrl })).toBe(
        `connect ${preparePeerConnectUrl(remoteUrl, "placeholder-token")}`,
      );
    }
    for (const remoteUrl of ["ws://h:9300", "ws://h:9300/", "ws://h:9300/peer", "ws://h:9300/peer?token=x"]) {
      expect(peerKeyId({ mode: "consumer-connect", remoteUrl })).toBe("connect ws://h:9300/peer");
    }
    expect(peerKeyId({ mode: "consumer-connect", remoteUrl: "ws://h:9300/peer/" })).toBe("connect ws://h:9300/peer/");
    expect(peerKeyId({ mode: "host-listen", listenHost: "127.0.0.1", listenPort: 9300 })).toBe("listen 127.0.0.1:9300");
  });

  it("each spelling of the address uses and forgets the key stored for /peer", async () => {
    for (const connect of ["ws://h:9300", "ws://h:9300/", "ws://h:9300/peer", "ws://h:9300/peer?token=x"]) {
      await savePeerKey("connect ws://h:9300/peer", "stored-key-0123456789");
      const plan = await planPeerFromCli({ ...base, connect });
      expect(plan.keyId).toBe("connect ws://h:9300/peer");
      expect(plan.config?.peerToken).toBe("stored-key-0123456789");
      const forget = await planPeerFromCli({ ...base, connect, forget: true });
      expect(forget.keyId).toBe("connect ws://h:9300/peer");
      expect(await forgetPeerKey(forget.keyId!)).toBe(true);
      expect(await loadPeerKey("connect ws://h:9300/peer")).toBeUndefined();
    }
  });

  it("/peer/ is another address: the error names its id and --peer-forget leaves the /peer key", async () => {
    await savePeerKey("connect ws://h:9300/peer", "stored-key-0123456789");
    await expect(planPeerFromCli({ ...base, connect: "ws://h:9300/peer/" })).rejects.toThrow(
      "No stored peer key for connect ws://h:9300/peer/. Pass --peer-token or pair again.",
    );
    const forget = await planPeerFromCli({ ...base, connect: "ws://h:9300/peer/", forget: true });
    expect(await forgetPeerKey(forget.keyId!)).toBe(false);
    expect(await loadPeerKey("connect ws://h:9300/peer")).toBe("stored-key-0123456789");
  });

  it("a short --peer-token keeps the length error", async () => {
    await expect(planPeerFromCli({ ...base, connect: "ws://h:9300", token: "short" })).rejects.toThrow(
      /--peer-token \(or BEHAVON_DEVTOOLS_PEER_TOKEN\) must be at least 8 characters/,
    );
    await savePeerKey("connect ws://h:9300/peer", "stored-key-0123456789");
    const forget = await planPeerFromCli({ ...base, connect: "ws://h:9300", token: "short", forget: true });
    expect(await forgetPeerKey(forget.keyId!)).toBe(true);
  });

  it("a listener without a key or --peer-pair names the id and points to --peer-pair", async () => {
    await expect(planPeerFromCli({ ...base, role: "host", listen: "127.0.0.1:9300", connect: undefined })).rejects.toThrow(
      "No stored peer key for listen 127.0.0.1:9300. Pass --peer-token, or --peer-pair to pair.",
    );
  });
});
