// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { runtimeInspector } from "behavon/inspector";
import { demoCases as otherCases } from "../../en/demo/cases";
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
    label: `title ${id}`,
    optionLabel: `${id} · title ${id}`,
    whenToRead: `when ${id}`,
    tags: ["state-derivation"],
    entryFiles: [`ko/${id}/${id}.ts`],
    tier: "basic",
    purpose: "api",
    topic: "test",
    apis: ["useState"],
    prerequisites: [],
    related: [],
    tryChanging: `change ${id}`,
    environment: "browser",
    guide: { summary: `about ${id}`, steps: [`try ${id}`], why: [{ code: `code of ${id}`, text: `reason of ${id}` }] },
    create() {
      log.push(`create ${id}`);
      return { element: <Screen name={id} log={log} />, dispose: () => log.push(`dispose ${id}`) };
    },
  };
}

/** The lines of every source file of a case, without its tests. */
function sourceLines(item: DemoCase): string[] {
  const directory = join(dirname(fileURLToPath(import.meta.url)), "..", item.id);
  // Keep the existing local source check; resolve shared sources from registered paths.
  const shared = item.entryFiles
    .filter(name => !name.startsWith("ko/") && !name.startsWith("en/"))
    .map(name => join(directory, "..", "..", name));
  return readdirSync(directory)
    .filter(name => /\.tsx?$/.test(name) && !name.includes(".test."))
    .map(name => join(directory, name))
    .concat(shared)
    .flatMap(path => readFileSync(path, "utf8").split(/\r?\n/));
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
    expect(guide()).toContain("when a");
    expect(guide()).toContain("examples/ko/a/a.ts");
    expect(guide()).toContain("try a");
    expect(guide()).toContain("code of a");
    expect(guide()).toContain("reason of a");
    expect(container.querySelector("[data-guide] [data-tag-chip='state-derivation']")).not.toBeNull();
    expect(container.querySelector("[data-guide] + [data-case]")?.textContent).toBe("a");

    await act(async () => host.show("b"));
    expect(guide()).toContain("about b");
    expect(guide()).toContain("when b");
    expect(guide()).not.toContain("about a");
    await act(async () => host.dispose());
  });

  it("disposes the active case Model when switching back to the overview screen", async () => {
    const log: string[] = [];
    const container = document.createElement("div");
    const cases = [recordingCase("counter", log)];
    const host = createDemoHost(container, cases);
    await act(async () => {
      host.show("counter");
    });
    expect(log).toEqual(["create counter"]);
    await act(async () => {
      host.showOverview({
        lang: "ko",
        filteredCases: cases,
        filter: { tier: "all", query: "", selectedTags: [] },
      });
    });
    expect(log).toEqual(["create counter", "unmount counter", "dispose counter"]);
    expect(container.querySelector("[data-overview]")).not.toBeNull();
    expect(container.querySelector("[data-case]")).toBeNull();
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
      const lines = sourceLines(item);
      for (const reason of item.guide.why) {
        for (const quoted of reason.code.split("\n")) {
          expect.soft(lines.some((line) => line.includes(quoted.trim())), `${item.id}: ${quoted}`).toBe(true);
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

describe("the reflective and language cases", () => {
  it("can each be picked, and release every Model they made when switching away", async () => {
    const ids = [
      "reflective-workflow",
      "constraint-story-designer",
      "lolli-interpreter",
      "lolli-verification",
      "rule-compiler",
      "reflective-interpreter",
      "strategy-language",
    ];
    const container = document.createElement("div");
    const host = createDemoHost(container, demoCases);
    const live = () => runtimeInspector.getModels().length;
    try {
      await act(async () => {
        expect(host.show("counter").id).toBe("counter");
        await settle();
      });
      const withCounter = live();
      for (const id of ids) {
        await act(async () => {
          expect(host.show(id).id).toBe(id);
          await settle();
        });
        expect(container.querySelector("[data-case]")?.textContent, id).not.toBe("");
        // The counter is one Model; the case replaced it with at least one of its own.
        expect(live(), id).toBeGreaterThanOrEqual(withCounter);
        await act(async () => {
          expect(host.show("counter").id).toBe("counter");
          await settle();
        });
        expect(live(), `${id} left Models behind`).toBe(withCounter);
      }
    } finally {
      await act(async () => host.dispose());
    }
  });
});
