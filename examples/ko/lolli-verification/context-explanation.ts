import { type Term } from "behavon";
import { gAtom } from "../lolli-interpreter/ast";
import {
  FAMILY_DELTAS,
  FAMILY_GAMMAS,
  X,
  compareWithOracle,
  formatAnswer,
  formatQueryTerm,
} from "../lolli-interpreter/first-order-family";

/**
 * The explanation of the persistent and linear contexts, shown on screen and generated into the README
 * (ko and en). The contexts come from the query family; the answers of the examples come from running the
 * interpreter and the oracle. Only the words ("in words" and "why") are written here.
 */

export type Lang = "ko" | "en";
type Words = Readonly<Record<Lang, string>>;

const GAMMA_NOTES: readonly Words[] = [
  { ko: "쓸 수 있는 규칙이 없음", en: "No rules to use" },
  { ko: '"무엇이든 자기 자신과 같다"를 몇 번이든 씀', en: '"Anything equals itself", usable any number of times' },
  { ko: "p(a), p(b), q(b)가 참이고 몇 번이든 씀", en: "p(a), p(b), q(b) hold, usable any number of times" },
  {
    ko: "p(a)가 참이고, p(Z)이면 r(f(Z))라는 규칙을 몇 번이든 씀",
    en: 'p(a) holds, and the rule "if p(Z) then r(f(Z))" is usable any number of times',
  },
];

const DELTA_NOTES: readonly Words[] = [
  { ko: "꼭 써야 할 것이 없음", en: "Nothing that must be used" },
  { ko: "p(a)를 정확히 한 번 써야 함", en: "p(a) must be used exactly once" },
  { ko: "q(b)를 정확히 한 번 써야 함", en: "q(b) must be used exactly once" },
  { ko: "둘 다 한 번씩 써야 함", en: "Both must be used once each" },
  { ko: '"q(무엇이든)"을 값 하나를 정해 정확히 한 번 써야 함', en: '"q(anything)" must be used exactly once, for one chosen value' },
];

/** The goal of every example: the same goal in different contexts. */
export const EXAMPLE_GOAL: Term = gAtom("p", X);

const EXAMPLES: readonly { readonly gamma: number; readonly delta: number; readonly why: Words }[] = [
  {
    gamma: 2,
    delta: 0,
    why: {
      ko: "Γ의 사실은 지속이라 어느 쪽을 써도 되고 나머지는 안 써도 됩니다.",
      en: "Facts in Γ are persistent, so either may be used and the rest left unused.",
    },
  },
  { gamma: 0, delta: 3, why: { ko: "p(X)가 Δ의 p(a)를 쓰고 끝나면 q(b)가 남습니다.", en: "If p(X) uses p(a) from Δ, q(b) is left over." } },
  {
    gamma: 2,
    delta: 3,
    why: { ko: "Γ가 p(b)까지 주어도 Δ의 q(b)가 남으면 실패입니다.", en: "Even with p(b) from Γ, the q(b) left in Δ makes it fail." },
  },
  { gamma: 0, delta: 1, why: { ko: "Δ의 p(a)를 정확히 한 번 쓰고 끝납니다.", en: "It uses p(a) from Δ exactly once." } },
];

export interface ContextRow {
  /** "gamma-2" or "delta-0". */
  readonly key: string;
  /** "Γ#2" or "Δ#0". */
  readonly label: string;
  /** The context as text; empty when the context is empty. */
  readonly contents: readonly string[];
  readonly note: Words;
}

export function contextRows(): ContextRow[] {
  if (GAMMA_NOTES.length !== FAMILY_GAMMAS.length || DELTA_NOTES.length !== FAMILY_DELTAS.length) {
    throw new Error("The context notes do not match the query family: write a note for every context.");
  }
  return [
    ...FAMILY_GAMMAS.map((gamma, index) => ({
      key: `gamma-${index}`,
      label: `Γ#${index}`,
      contents: gamma.map(formatQueryTerm),
      note: GAMMA_NOTES[index],
    })),
    ...FAMILY_DELTAS.map((delta, index) => ({
      key: `delta-${index}`,
      label: `Δ#${index}`,
      contents: delta.map(formatQueryTerm),
      note: DELTA_NOTES[index],
    })),
  ];
}

export interface ContextExample {
  /** "Γ#2 · Δ#0". */
  readonly label: string;
  /** Answers as "X = a" (the query variable Y, unused by the goal, is left out). */
  readonly answers: readonly string[];
  /** Whether the interpreter and the oracle gave the same answers. */
  readonly agree: boolean;
  readonly why: Words;
}

let examples: ContextExample[] | undefined;

/** Runs the examples on the interpreter and the oracle, once; later calls return the same result. */
export function contextExamples(): readonly ContextExample[] {
  examples ??= EXAMPLES.map(({ gamma, delta, why }) => {
    const result = compareWithOracle(EXAMPLE_GOAL, FAMILY_GAMMAS[gamma], FAMILY_DELTAS[delta]);
    return {
      label: `Γ#${gamma} · Δ#${delta}`,
      answers: result.interpreter.map((answer) => formatAnswer(answer).split(", ")[0]),
      agree: result.agree,
      why,
    };
  });
  return examples;
}

/** Every text of the explanation, in both languages. */
export const CONTEXT_TEXT = {
  ko: {
    title: "문맥(Γ, Δ)이란?",
    question: '질의는 모두 "이 Γ와 Δ를 가지고 목표를 증명할 수 있는가, 있다면 X와 Y는 무엇이어야 하는가"를 묻습니다.',
    labels: '"Γ#2 Δ#0 goal#39"는 아래 목록의 Γ 2번, Δ 0번, 목표 39번이라는 뜻입니다.',
    sameOnScreen: '화면의 "문맥(Γ, Δ)이란?"을 펼치면 같은 설명이 나옵니다.',
    definitions: [
      { term: "지속 문맥 Γ", text: "몇 번이든 쓸 수 있고, 안 써도 되는 사실과 규칙입니다." },
      { term: "선형 문맥 Δ", text: "정확히 한 번씩 써야 하는 사실입니다. 증명이 끝났을 때 하나라도 남거나 두 번 쓰면 실패입니다." },
    ],
    examplesLead: (goal: string) => `같은 목표 ${goal}도 문맥에 따라 답이 달라집니다. 아래 답은 해석기를 돌려 얻었습니다.`,
    agree: "해석기와 오라클의 답이 모두 같습니다.",
    disagree: "해석기와 오라클의 답이 다른 예가 있습니다.",
    closing: '보통의 논리라면 남는 사실은 문제가 되지 않습니다. Δ에서는 남으면 실패라서, "몇 개 있는가", "다 썼는가"를 따질 수 있습니다.',
    headings: { context: "문맥", contents: "내용", words: "말로 하면", query: "질의", answers: "답", why: "이유" },
    empty: "비어 있음",
    none: "해 없음",
  },
  en: {
    title: "What are the contexts (Γ, Δ)?",
    question: 'Every query asks: "can the goal be proven from this Γ and Δ, and if so, what must X and Y be?"',
    labels: '"Γ#2 Δ#0 goal#39" means Γ number 2, Δ number 0 and goal number 39 of the lists below.',
    sameOnScreen: 'Opening "What are the contexts (Γ, Δ)?" on screen shows the same explanation.',
    definitions: [
      { term: "Persistent context Γ", text: "facts and rules that may be used any number of times, or not at all." },
      { term: "Linear context Δ", text: "facts that must each be used exactly once. A proof fails if one is left over or used twice." },
    ],
    examplesLead: (goal: string) => `The same goal ${goal} has different answers in different contexts. The answers below come from running the interpreter.`,
    agree: "The interpreter and the oracle give the same answers.",
    disagree: "For some examples the interpreter and the oracle disagree.",
    closing: "In ordinary logic a fact left over does no harm. In Δ it makes the proof fail, which is what lets a proof count resources and require that all are used.",
    headings: { context: "Context", contents: "Contents", words: "In words", query: "Query", answers: "Answers", why: "Why" },
    empty: "empty",
    none: "none",
  },
} as const;

/** The goal of the examples as text. */
export const exampleGoalText = (): string => formatQueryTerm(EXAMPLE_GOAL);

/** The README's whole context section in Markdown: heading, explanation, both tables, closing. */
export function renderContextSection(lang: Lang): string {
  const t = CONTEXT_TEXT[lang];
  const h = t.headings;
  const shown = contextExamples();
  const contexts = contextRows().map(
    (row) => `| ${row.label} | ${row.contents.length === 0 ? `(${t.empty})` : `\`${row.contents.join(", ")}\``} | ${row.note[lang]} |`,
  );
  const examplesRows = shown.map(
    (example) => `| ${example.label} | ${example.answers.length === 0 ? t.none : example.answers.join(", ")} | ${example.why[lang]} |`,
  );
  return [
    `## ${t.title}`,
    "",
    `${t.question} ${t.labels} ${t.sameOnScreen}`,
    "",
    ...t.definitions.map((definition) => `- **${definition.term}**: ${definition.text}`),
    "",
    `| ${h.context} | ${h.contents} | ${h.words} |`,
    "| --- | --- | --- |",
    ...contexts,
    "",
    `${t.examplesLead(`\`${exampleGoalText()}\``)} ${shown.every((example) => example.agree) ? t.agree : t.disagree}`,
    "",
    `| ${h.query} | ${h.answers} | ${h.why} |`,
    "| --- | --- | --- |",
    ...examplesRows,
    "",
    t.closing,
  ].join("\n");
}
