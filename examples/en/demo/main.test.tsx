// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { demoCases } from "./cases";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const run = async (action: () => void) => {
  await act(async () => {
    action();
    await settle();
  });
};

// Loads the real page (the body of index.html) and the real entry (main.tsx) into jsdom.
// What only a browser decides, such as how the CSS looks, is outside this test.
describe("the demo page", () => {
  it("lists the cases, follows the address, starts a case over, and keeps the reasons folded", async () => {
    const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "index.html"), "utf8");
    const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
    document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/, "");
    location.hash = "#counter";
    await act(async () => {
      await import("./main");
      await settle();
    });

    const picker = document.querySelector("#case") as HTMLSelectElement;
    const restart = document.querySelector("#restart") as HTMLButtonElement;
    const summary = () => document.querySelector("[data-guide] p")?.textContent;
    const guideOf = (id: string) => demoCases.find((item) => item.id === id)?.guide.summary;
    const button = (label: string) =>
      [...document.querySelectorAll("[data-case] button")].find((item) => item.textContent === label) as HTMLButtonElement;
    const count = () => document.querySelector("[data-case] output")?.textContent;

    // The selector lists every case by its label, and the case named in the address is shown.
    expect([...picker.options].map((option) => option.textContent)).toEqual(demoCases.map((item) => item.label));
    expect(restart.textContent).toBe("Start over");
    expect(picker.value).toBe("counter");
    expect(summary()).toBe(guideOf("counter"));

    // "Why it works this way" is folded until it is opened.
    const reasons = document.querySelector("[data-guide] details") as HTMLDetailsElement;
    expect(reasons.open).toBe(false);
    expect(reasons.querySelector("summary")?.textContent).toBe("Why it works this way");

    // Start over opens the same case again from its initial state.
    await run(() => button("+5").click());
    expect(count()).toBe("5");
    await run(() => restart.click());
    expect(count()).toBe("0");
    expect(picker.value).toBe("counter");

    // Picking another case changes the address, and the address changes the case.
    await run(() => {
      picker.value = "turnstile";
      picker.dispatchEvent(new Event("change"));
    });
    await run(() => undefined);
    expect(location.hash).toBe("#turnstile");
    expect(summary()).toBe(guideOf("turnstile"));

    await run(() => {
      location.hash = "#elevator";
    });
    await run(() => undefined);
    expect(picker.value).toBe("elevator");
    expect(summary()).toBe(guideOf("elevator"));

    // An address that names no case shows the first one.
    await run(() => {
      location.hash = "#nowhere";
    });
    await run(() => undefined);
    expect(picker.value).toBe("counter");

    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(document.querySelector("[data-case]")).toBeNull();
  });
});
