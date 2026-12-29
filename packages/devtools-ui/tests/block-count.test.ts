import { resolvePeerConfigFromCli } from "../src/server/peer-transport.js";
import { parseCliArgs } from "../src/server/cli.js";
import { expect, it } from "vitest";
import { parseBlockCount } from "../src/server/connection-guard.js";

it("BUG-244: accepts inclusive boundaries and explains invalid block counts", () => {
  for (const value of [1, "1", 1_000_000, "1000000"]) {
    expect(parseBlockCount(value, "count")).toBe(Number(value));
  }
  for (const value of [0, "0", 1.5, "1.5", 1_000_001, "1000001"]) {
    expect(() => parseBlockCount(value, "count")).toThrow(/1.*1,000,000/);
  }
});


it("BUG-244: CLI rejects either oversized block count with its range", () => {
  for (const flag of ["--block-after-delayed", "--block-after-permanent"]) {
    expect(() => parseCliArgs([flag, "1000001"], {})).toThrow(/1.*1,000,000/);
  }
});


it("DOC-095: UI peer defaults to 9231 and preserves explicit remote ports", () => {
  const resolve = (args: string[]) => resolvePeerConfigFromCli(parseCliArgs(args, {}).peerInput);
  expect(resolve(["--peer-role", "host", "--peer-token", "test-secret"])).toMatchObject({ listenPort: 9231 });
  expect(resolve(["--peer-role", "host", "--peer-listen", "9230", "--peer-token", "test-secret"])).toMatchObject({ listenPort: 9230 });
  expect(resolve(["--peer-role", "consumer", "--peer-connect", "ws://host:9230/peer", "--peer-token", "test-secret"])).toMatchObject({ remoteUrl: "ws://host:9230/peer" });
});
