import { LOLLI_PROPERTIES, type LolliPropertyId } from "../lolli-interpreter/properties";
import type { Lang } from "./context-explanation";
import { PROPERTY_CASES } from "./verification";

/**
 * The names and meanings of the checked properties, shown on screen and generated into the README (ko and en).
 * The list, the order and the seed offsets come from LOLLI_PROPERTIES; the English text is each property's
 * `name` there, which the property tests also use. Only the Korean text is written here.
 */

const KO: Record<LolliPropertyId, string> = {
  exchange: "교환: 문맥의 순서는 결과를 바꾸지 않는다",
  multiplicity: "개수: 자원 두 개와 한 개는 다르다",
  "linear-use": "선형 사용: 원자들의 ⊗는 선형 사실을 정확히 다 쓰고, 남기려면 ⊤가 있어야 한다",
  "persistent-use": "지속 사용: 지속 절은 안 써도 되고 여러 번 써도 된다",
  "tensor-split": "⊗ 분할: G1 ⊗ G2는 Δ를 나눠 각각 증명할 수 있을 때만 성립한다",
  "additive-sharing": "& 공유: G1 & G2는 두 쪽에 같은 선형 문맥을 준다",
  scope: "범위: 가정은 그 함의 안에서만 쓸 수 있다",
  "failure-isolation": "실패 격리: 실패한 갈래는 자원도 바인딩도 남기지 않는다",
  bang: "!: !G는 Δ가 비어 있고 G가 빈 Δ로 증명될 때만 성립한다",
  "alpha-invariance": "알파 불변: 묶인 변수 이름을 바꿔도 해가 같다",
};

export interface PropertyRow {
  readonly id: LolliPropertyId;
  /** "교환" / "Exchange". */
  readonly name: string;
  /** What the property says. */
  readonly meaning: string;
  readonly offset: number;
}

/** "Name: meaning" of a property. */
export function propertyLabel(id: LolliPropertyId, lang: Lang): string {
  const property = LOLLI_PROPERTIES.find((candidate) => candidate.id === id);
  if (property === undefined) throw new Error(`Unknown property ${id}`);
  return lang === "ko" ? KO[id] : property.name;
}

export function propertyRows(lang: Lang): PropertyRow[] {
  return LOLLI_PROPERTIES.map((property) => {
    const label = propertyLabel(property.id, lang);
    const colon = label.indexOf(": ");
    if (colon < 0) throw new Error(`Property text needs "name: meaning": ${label}`);
    return { id: property.id, name: label.slice(0, colon), meaning: label.slice(colon + 2), offset: property.offset };
  });
}

const TEXT = {
  ko: {
    title: "속성",
    lead: (count: number, cases: number) =>
      `선형 논리 속성 ${count}개를 검사합니다. 속성마다 시드에 자기 오프셋을 더한 값으로 질의 ${cases}개를 생성하므로, 같은 시드면 같은 질의를 검사합니다. 통과는 생성한 질의에서 어긋난 것이 없었다는 뜻이지 증명이 아닙니다.`,
    headings: { name: "속성", meaning: "뜻", offset: "시드 오프셋" },
  },
  en: {
    title: "Properties",
    lead: (count: number, cases: number) =>
      `Checks ${count} linear-logic properties. Each property generates ${cases} queries from the seed plus its own offset, so the same seed checks the same queries. A pass means nothing went wrong on the generated queries; it is not a proof.`,
    headings: { name: "Property", meaning: "Meaning", offset: "Seed offset" },
  },
} as const;

/** The README's property section in Markdown. */
export function renderPropertySection(lang: Lang): string {
  const t = TEXT[lang];
  const rows = propertyRows(lang);
  return [
    `## ${t.title}`,
    "",
    t.lead(rows.length, PROPERTY_CASES),
    "",
    `| ${t.headings.name} | ${t.headings.meaning} | ${t.headings.offset} |`,
    "| --- | --- | --- |",
    ...rows.map((row) => `| ${row.name} | ${row.meaning} | ${row.offset} |`),
  ].join("\n");
}
