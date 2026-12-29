// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { checkGuideObservation, type GuideObservation } from "./guide-observation";

function fixture() {
  const root = document.createElement("div");
  root.innerHTML = `<aside data-guide><ol><li>Calculate shows 3 * 4 = 12.</li></ol>
    <div data-guide-related><a data-case-link="lambda-calculus" href="#lambda-calculus">Lambda</a></div></aside>
    <section data-case><button>Calculate</button><output>3 * 4 = 12</output></section>`;
  const task: GuideObservation = {
    id: "peano-arithmetic", lang: "en", stepIndex: 0, action: "Calculate",
    result: "3 * 4 = 12", resultSelector: "output",
    readme: "<!-- demo-guide:start -->\n1. Calculate shows 3 * 4 = 12.\n<!-- demo-guide:end -->",
    hasCase: id => id === "lambda-calculus",
  };
  return { root, task };
}

describe("guide observation failure boundaries", () => {
  it("accepts an observed task with CRLF documentation", () => {
    const { root, task } = fixture();
    expect(() => checkGuideObservation(root, { ...task, readme: task.readme.replaceAll("\n", "\r\n") })).not.toThrow();
  });

  it("requires the named action on the actual screen", () => {
    const { root, task } = fixture();
    root.querySelector("[data-case] button")!.textContent = "Other";
    expect(() => checkGuideObservation(root, task)).toThrow("screen action missing: Calculate");
  });

  it("includes the case, language, step and actual value when the result is wrong", () => {
    const { root, task } = fixture();
    root.querySelector("output")!.textContent = "3 * 4 = 13";
    expect(() => checkGuideObservation(root, task)).toThrow(
      "peano-arithmetic/en step 1: actual result: expected 3 * 4 = 12; got 3 * 4 = 13",
    );
  });

  it("requires a README task section even if its prose contains the right answer", () => {
    const { root, task } = fixture();
    expect(() => checkGuideObservation(root, { ...task, readme: "1. Calculate shows 3 * 4 = 12." }))
      .toThrow("README task section missing");
  });

  it("ignores a matching line outside the generated README section", () => {
    const { root, task } = fixture();
    const readme = "1. Calculate shows 3 * 4 = 12.\n<!-- demo-guide:start -->\n1. Wrong.\n<!-- demo-guide:end -->";
    expect(() => checkGuideObservation(root, { ...task, readme })).toThrow("README task differs");
  });

  it("rejects a mismatched related href even if the data ID is registered", () => {
    const { root, task } = fixture();
    root.querySelector("a")!.setAttribute("href", "#wrong");
    expect(() => checkGuideObservation(root, task)).toThrow("invalid related destination");
  });
});
