// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { Distribution } from "./distribution";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const stats = { n: 3, operations: 1, meanUs: 0, p50Us: 0, p95Us: null, p99Us: null, maxUs: 0,
  sdUs: 0, cvPercent: null, relative: null, absolute: null };

async function chartText(chunkMs: number[]) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const result = { measurements: [{ library: "Behavon" as const, chunkMs }],
    distributions: { Behavon: stats } } as unknown as Parameters<typeof Distribution>[0]["result"];
  await act(async () => root.render(<Distribution result={result} />));
  const details = container.querySelector("details")!;
  details.open = true;
  await act(async () => { details.dispatchEvent(new Event("toggle")); });
  const text = container.textContent ?? "";
  await act(async () => root.unmount());
  container.remove();
  return text;
}

it("labels the chart range with the measured maximum, including an all-zero run", async () => {
  expect(await chartText([0, 0, 0])).toContain("0–0.000 ms");
  expect(await chartText([1, 2, 3])).toContain("0–3.000 ms");
});

it("labels every bar title with the measured maximum, including an all-zero run", async () => {
  const zero = await chartText([0, 0, 0]);
  expect(zero).not.toContain("0.063");
  expect(zero).not.toContain("1.000 ms");
  expect(await chartText([1, 3])).toMatch(/–3\.000 ms · 1$/);
});
