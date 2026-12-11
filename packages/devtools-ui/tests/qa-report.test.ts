import { expect, it, vi } from "vitest";
import { createIssueReport, readIssueReport } from "../src/client/models/qa-report.js";
import type { DevToolsClientAdapter } from "../src/client/api/devtools-client.js";

const notes = { steps: "Cancel", expected: "5", actual: "4" };
const url = "https://secret@localhost/?tab=inspector&model=1&field=output.stock&bridge=demo&token=secret#token=secret";

it("exports only notes, status and safe coordinates by default", async () => {
  const query = vi.fn().mockResolvedValue({ bridgeId: "demo", bufferedEventCount: 3 });
  const adapter = { query } as unknown as DevToolsClientAdapter;
  const file = await createIssueReport(adapter, "one", url, notes, false);
  expect(query).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith("one", "ping", {});
  expect(JSON.stringify(file)).not.toContain("secret");
  expect(file).not.toHaveProperty("events");
  expect(readIssueReport(file)).toMatchObject({ ...notes, retainedEvents: 3 });
  expect(readIssueReport(file)?.location).toContain("field=output.stock");
  expect(() => readIssueReport({ qaReport: { ...file.qaReport, location: url } })).toThrow();
});

it("rejects a changed bridge before requesting an attachment", async () => {
  const query = vi.fn().mockResolvedValue({ bridgeId: "different" });
  const adapter = { query } as unknown as DevToolsClientAdapter;
  await expect(createIssueReport(adapter, "one", url, notes, true)).rejects.toThrow("Session changed");
});
