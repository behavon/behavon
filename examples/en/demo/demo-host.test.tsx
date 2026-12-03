// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { demoCases as otherCases } from "../../ko/demo/cases";
import { demoCases, type DemoCase } from "./cases";
import { createDemoHost } from "./demo-host";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function Screen({ name, log }: { readonly name: string; readonly log: string[] }) {
  useEffect(() => () => {
    log.push(`unmount ${name}`);
  }, [log, name]);
  return <p>{name}</p>;
}

function recordingCase(id: string, log: string[]): DemoCase {
  return {
    id,
    label: id,
    guide: { summary: `about ${id}`, steps: [`try ${id}`], why: [{ code: `code of ${id}`, text: `reason of ${id}` }] },
    create() {
      log.push(`create ${id}`);
      return { element: <Screen name={id} log={log} />, dispose: () => log.push(`dispose ${id}`) };
    },
  };
}

/** The lines of every source file of a case, without its tests. */
function sourceLines(id: string): string[] {
  const directory = join(dirname(fileURLToPath(import.meta.url)), "..", id);
  return readdirSync(directory)
    .filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."))
    .flatMap((name) => readFileSync(join(directory, name), "utf8").split(/\r?\n/));
}

describe("demo host", () => {
  it("removes the previous screen before releasing its Models", async () => {
    const log: string[] = [];
    const container = document.createElement("div");
    const host = createDemoHost(container, [recordingCase("a", log), recordingCase("b", log)]);
    await act(async () => host.show("a"));
    await act(async () => host.show("b"));
    expect(container.querySelector("[data-case]")?.textContent).toBe("b");
    await act(async () => host.dispose());
    expect(log).toEqual(["create a", "create b", "unmount a", "dispose a", "unmount b", "dispose b"]);
  });

  it("starts the same case again with fresh Models and a fresh screen", async () => {
    const log: string[] = [];
    const host = createDemoHost(document.createElement("div"), [recordingCase("a", log)]);
    await act(async () => host.show("a"));
    await act(async () => host.show("a"));
    await act(async () => host.dispose());
    expect(log).toEqual(["create a", "create a", "unmount a", "dispose a", "unmount a", "dispose a"]);
  });

  it("falls back to the first case for an unknown id", async () => {
    const log: string[] = [];
    const host = createDemoHost(document.createElement("div"), [recordingCase("a", log)]);
    let shown: DemoCase | undefined;
    await act(async () => {
      shown = host.show("nowhere");
    });
    expect(shown?.id).toBe("a");
    await act(async () => host.dispose());
  });

  it("shows the guide of the case above its screen and replaces it on switching", async () => {
    const container = document.createElement("div");
    const host = createDemoHost(container, [recordingCase("a", []), recordingCase("b", [])]);
    await act(async () => host.show("a"));
    const guide = () => container.querySelector("[data-guide]")?.textContent ?? "";
    expect(guide()).toContain("about a");
    expect(guide()).toContain("try a");
    expect(guide()).toContain("code of a");
    expect(guide()).toContain("reason of a");
    expect(container.querySelector("[data-guide] + [data-case]")?.textContent).toBe("a");

    await act(async () => host.show("b"));
    expect(guide()).toContain("about b");
    expect(guide()).not.toContain("about a");
    await act(async () => host.dispose());
  });

  it("shows and releases every case without errors", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const container = document.createElement("div");
    document.body.append(container);
    const host = createDemoHost(container, demoCases);
    for (const item of demoCases) {
      await act(async () => {
        host.show(item.id);
        await settle();
      });
      expect(container.querySelector("[data-case]")?.textContent, item.id).not.toBe("");
      expect(container.querySelector("[data-guide]")?.textContent, item.id).toContain(item.guide.summary);
    }
    await act(async () => host.dispose());
    container.remove();
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("demo guides", () => {
  it("say what the case is, what to try, and why", () => {
    for (const item of demoCases) {
      expect(item.guide.summary, item.id).not.toBe("");
      expect(item.guide.steps.length, item.id).toBeGreaterThan(0);
      expect(item.guide.why.length, item.id).toBeGreaterThan(0);
    }
  });

  it("quote only code that is in the case's sources", () => {
    for (const item of demoCases) {
      const lines = sourceLines(item.id);
      for (const reason of item.guide.why) {
        for (const quoted of reason.code.split("\n")) {
          expect(lines.some((line) => line.includes(quoted.trim())), `${item.id}: ${quoted}`).toBe(true);
        }
      }
    }
  });

  it("have the same shape and the same code in the other language", () => {
    const shape = (cases: readonly DemoCase[]) => cases.map((item) => ({
      id: item.id,
      steps: item.guide.steps.length,
      code: item.guide.why.map((reason) => reason.code),
    }));
    expect(shape(demoCases)).toEqual(shape(otherCases));
  });
});
