export interface GuideObservation {
  readonly id: string;
  readonly lang: "ko" | "en";
  readonly stepIndex: number;
  readonly action: string;
  readonly result: string;
  readonly resultSelector: string;
  readonly readme: string;
  readonly hasCase: (id: string) => boolean;
}

/** Checks a selected task against an independent oracle after real host interaction. */
export function checkGuideObservation(root: ParentNode, task: GuideObservation): void {
  const context = `${task.id}/${task.lang} step ${task.stepIndex + 1}`;
  function require(condition: boolean, detail: string): void {
    if (!condition) throw new Error(`${context}: ${detail}`);
  }
  const instruction = root.querySelectorAll("[data-guide] ol > li")[task.stepIndex]?.textContent ?? "";
  require(instruction.includes(task.action), `guide action missing: ${task.action}`);
  let foundAction = false;
  for (const button of root.querySelectorAll("[data-case] button")) {
    if (button.textContent === task.action) { foundAction = true; break; }
  }
  require(foundAction, `screen action missing: ${task.action}`);
  require(instruction.includes(task.result), `guide result missing: ${task.result}`);
  const actual = root.querySelector(`[data-case] ${task.resultSelector}`)?.textContent;
  require(actual === task.result, `actual result: expected ${task.result}; got ${actual ?? "<missing>"}`);
  // Only the generated task section counts; an unrelated prose/example elsewhere cannot mask drift.
  const start = task.readme.indexOf("<!-- demo-guide:start");
  const end = task.readme.indexOf("<!-- demo-guide:end -->", start);
  require(start >= 0 && end > start, "README task section missing");
  const stepStart = task.readme.indexOf(`\n${task.stepIndex + 1}. `, start);
  const lineEnd = task.readme.indexOf("\n", stepStart + 1);
  const readmeStep = stepStart >= start && stepStart < end
    ? task.readme.slice(stepStart + 1, lineEnd).replace(/\r$/, "") : undefined;
  require(readmeStep === `${task.stepIndex + 1}. ${instruction}`, "README task differs from displayed guide");
  for (const link of root.querySelectorAll<HTMLAnchorElement>("[data-guide-related] a")) {
    const id = link.dataset.caseLink ?? "";
    require(task.hasCase(id) && link.getAttribute("href") === `#${id}`, `invalid related destination: ${id}`);
  }
}
