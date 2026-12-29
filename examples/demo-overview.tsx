import { EXAMPLE_PURPOSE_LABELS, getExamplePurpose } from "./example-purpose";
import type { ReactElement } from "react";
import {
  EXAMPLE_TAGS,
  EXAMPLE_TAG_BY_ID,
  STARTER_CASE_IDS,
  type ExampleEnvironment,
  type ExampleTagId,
  type ExampleTier,
} from "./catalog";

export interface DemoFilterState {
  readonly tier: "all" | ExampleTier;
  readonly query: string;
  readonly selectedTags: readonly ExampleTagId[];
}

export interface OverviewCaseSummary {
  readonly id: string;
  readonly label: string;
  readonly optionLabel: string;
  readonly whenToRead: string;
  readonly tags: readonly ExampleTagId[];
  readonly entryFiles: readonly string[];
  readonly tier: ExampleTier;
  readonly topic: string;
  readonly apis: readonly string[];
  readonly environment: ExampleEnvironment;
  readonly guide: {
    readonly summary: string;
  };
}

export function filterDemoCases<T extends OverviewCaseSummary>(
  cases: readonly T[],
  filter: DemoFilterState,
): readonly T[] {
  const rawQuery = filter.query.trim();
  const q = rawQuery.toLowerCase();
  const exactApi = q.startsWith("api:") ? q.slice(4).trim() : undefined;
  return cases.filter((item) => {
    if (filter.tier !== "all" && item.tier !== filter.tier) return false;
    if (!filter.selectedTags.every((tag) => item.tags.includes(tag))) return false;
    if (q === "") return true;
    if (exactApi !== undefined) {
      return exactApi === "" || item.apis.some((api) => api.toLowerCase() === exactApi);
    }
    return (
      item.id.toLowerCase().includes(q) ||
      item.label.toLowerCase().includes(q) ||
      item.topic.toLowerCase().includes(q) ||
      item.whenToRead.toLowerCase().includes(q) ||
      item.guide.summary.toLowerCase().includes(q) ||
      item.apis.some((api) => api.toLowerCase().includes(q)) ||
      item.tags.some((tagId) => {
        const def = EXAMPLE_TAG_BY_ID.get(tagId);
        return (
          tagId.toLowerCase().includes(q) ||
          (def !== undefined &&
            (def.label.ko.toLowerCase().includes(q) || def.label.en.toLowerCase().includes(q)))
        );
      })
    );
  });
}

export function countCasesWithTag<T extends OverviewCaseSummary>(
  cases: readonly T[],
  filter: DemoFilterState,
  tag: ExampleTagId,
): number {
  const nextTags = filter.selectedTags.includes(tag)
    ? filter.selectedTags
    : [...filter.selectedTags, tag];
  return filterDemoCases(cases, { ...filter, selectedTags: nextTags }).length;
}

const TIER_BADGE = {
  ko: {
    basic: "Basic · 기초",
    integrated: "Integrated · 통합",
    showcase: "Showcase · 응용",
  },
  en: {
    basic: "Basic",
    integrated: "Integrated",
    showcase: "Showcase",
  },
} as const;

const GROUP_HEADING = {
  ko: {
    core: "핵심 메커니즘",
    domain: "적용·시스템 영역",
    specialty: "규칙·언어 전문 영역",
  },
  en: {
    core: "Core mechanisms",
    domain: "Application & system domains",
    specialty: "Rule machines & PL specialty",
  },
} as const;

export interface DemoOverviewProps<T extends OverviewCaseSummary = OverviewCaseSummary> {
  readonly lang: "ko" | "en";
  readonly allCases: readonly T[];
  readonly filteredCases: readonly T[];
  readonly filter: DemoFilterState;
  readonly unknownHash?: string;
  readonly onSelectCase?: (id: string) => void;
  readonly onToggleTag?: (tag: ExampleTagId) => void;
  readonly onResetFilters?: () => void;
}

export function DemoOverview<T extends OverviewCaseSummary>({
  lang,
  allCases,
  filteredCases,
  filter,
  unknownHash,
  onSelectCase,
  onToggleTag,
  onResetFilters,
}: DemoOverviewProps<T>): ReactElement {
  const ko = lang === "ko";
  const hasActiveFilter =
    filter.tier !== "all" || filter.query.trim() !== "" || filter.selectedTags.length > 0;
  const byId = new Map(allCases.map((item) => [item.id, item]));
  const starters = STARTER_CASE_IDS.map((id) => byId.get(id)).filter(
    (item): item is T => item !== undefined,
  );

  const openCase = (id: string, event: React.MouseEvent) => {
    if (onSelectCase !== undefined) {
      event.preventDefault();
      onSelectCase(id);
    }
  };

  return (
    <section data-overview data-lang={lang}>
      {unknownHash !== undefined && unknownHash !== "" ? (
        <div
          data-unknown-hash={unknownHash}
          role="status"
          style={{
            background: "#fff8c5",
            border: "1px solid #d4a72c",
            borderRadius: 6,
            padding: "8px 12px",
            marginBottom: 14,
            fontSize: "0.9rem",
          }}
        >
          {ko
            ? `'#${unknownHash}' 이름의 예제를 찾지 못해 전체 길잡이를 표시합니다.`
            : `No example matched '#${unknownHash}'. Showing the overview map instead.`}
        </div>
      ) : null}

      <div
        style={{
          background: "#f6f8fa",
          border: "1px solid #d0d7de",
          borderRadius: 8,
          padding: "14px 16px",
          marginBottom: 18,
        }}
      >
        <h1 style={{ fontSize: "1.15rem", margin: "0 0 6px" }}>
          {ko
            ? "무엇을 만들거나 확인하고 싶으신가요?"
            : "What are you trying to build or explore?"}
        </h1>
        <p style={{ margin: 0, fontSize: "0.92rem", color: "#424a53" }}>
          {ko
            ? `총 ${allCases.length}개 예제가 관심 키워드별로 묶여 있습니다. 처음이라면 아래 6단계 시작 코스를 순서대로 눌러 보고, 특정 주제(D3 시각화, 게임·ECS, 트랜잭션, 서버, 상태기계·언어론 등)만 보고 싶다면 상단 키워드 칩을 골라 필터링하세요.`
            : `Browse ${allCases.length} examples by theme and domain keywords. Follow the 6-step starter path below if you are new, or click keyword chips above to focus only on topics you care about (D3 data joins, ECS/simulations, transactions, servers, state machines, or PL/logic).`}
        </p>
      </div>

      {!hasActiveFilter && starters.length > 0 ? (
        <section data-starter-path style={{ marginBottom: 22 }}>
          <h2 style={{ fontSize: "1.02rem", margin: "0 0 8px" }}>
            {ko
              ? "처음 시작하는 추천 6단계 코스"
              : "Recommended 6-step starter path"}
          </h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(270px, 1fr))",
              gap: 10,
            }}
          >
            {starters.map((item, index) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                data-starter-card={item.id}
                onClick={(e) => openCase(item.id, e)}
                style={{
                  display: "block",
                  textDecoration: "none",
                  color: "inherit",
                  border: "1px solid #0969da",
                  background: "#f0f7ff",
                  borderRadius: 6,
                  padding: "10px 12px",
                }}
              >
                <div style={{ fontSize: "0.8rem", color: "#0969da", fontWeight: 600 }}>
                  {ko ? `${index + 1}단계` : `Step ${index + 1}`} · <code>{item.id}</code>
                </div>
                <div style={{ fontWeight: 700, margin: "3px 0 4px", fontSize: "0.95rem" }}>
                  {item.label}
                </div>
                <div style={{ fontSize: "0.84rem", color: "#32383f" }}>{item.whenToRead}</div>
              </a>
            ))}
          </div>
        </section>
      ) : null}

      {!hasActiveFilter ? (
        <details style={{ marginBottom: 18 }}>
          <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "0.95rem" }}>
            {ko ? "14개 테마·키워드 설명 보기" : "About the 14 theme & domain keywords"}
          </summary>
          <div style={{ marginTop: 8, display: "grid", gap: 10 }}>
            {(["core", "domain", "specialty"] as const).map((group) => (
              <div key={group}>
                <div style={{ fontSize: "0.85rem", fontWeight: 700, marginBottom: 4 }}>
                  {GROUP_HEADING[lang][group]}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {EXAMPLE_TAGS.filter((t) => t.group === group).map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      data-overview-tag={tag.id}
                      onClick={() => onToggleTag?.(tag.id)}
                      style={{
                        textAlign: "left",
                        padding: "4px 8px",
                        fontSize: "0.82rem",
                        borderRadius: 4,
                        border: "1px solid #d0d7de",
                        background: "#fff",
                        cursor: "pointer",
                      }}
                      title={tag.description[lang]}
                    >
                      <strong>{tag.label[lang]}</strong> — {tag.description[lang]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      ) : null}

      <section data-overview-results>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
            marginBottom: 10,
          }}
        >
          <h2 style={{ fontSize: "1.02rem", margin: 0 }}>
            {hasActiveFilter
              ? ko
                ? `필터링된 예제 (${filteredCases.length} / ${allCases.length})`
                : `Filtered examples (${filteredCases.length} / ${allCases.length})`
              : ko
                ? `전체 예제 (${allCases.length})`
                : `All examples (${allCases.length})`}
          </h2>
          {hasActiveFilter && onResetFilters !== undefined ? (
            <button type="button" data-reset-filters onClick={onResetFilters}>
              {ko ? "필터 초기화" : "Reset filters"}
            </button>
          ) : null}
        </div>

        {filteredCases.length === 0 ? (
          <div
            data-empty-results
            style={{
              border: "1px dashed #d0d7de",
              borderRadius: 6,
              padding: "20px 16px",
              textAlign: "center",
            }}
          >
            <p style={{ margin: "0 0 10px" }}>
              {ko
                ? "선택한 키워드·분류·검색어를 모두 만족하는 예제가 없습니다."
                : "No examples match all selected keywords, tier, and search query."}
            </p>
            {onResetFilters !== undefined ? (
              <button type="button" data-reset-filters onClick={onResetFilters}>
                {ko ? "모든 필터 초기화" : "Clear all filters"}
              </button>
            ) : null}
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
              gap: 12,
            }}
          >
            {filteredCases.map((item) => (
              <article
                key={item.id}
                data-overview-card={item.id}
                style={{
                  border: "1px solid #d0d7de",
                  borderRadius: 6,
                  padding: "10px 12px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  background: "#fff",
                }}
              >
                <div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 6,
                      fontSize: "0.78rem",
                      color: "#57606a",
                    }}
                  >
                    <code>{item.id}</code>
                    <span>{TIER_BADGE[lang][item.tier]}</span>
                    <span data-case-purpose={item.id}>{EXAMPLE_PURPOSE_LABELS[getExamplePurpose(item.id)][lang]}</span>
                  </div>
                  <h3 style={{ fontSize: "0.96rem", margin: "4px 0 6px" }}>
                    <a
                      href={`#${item.id}`}
                      data-overview-link={item.id}
                      onClick={(e) => openCase(item.id, e)}
                      style={{ color: "#0969da", textDecoration: "none" }}
                    >
                      {item.label}
                    </a>
                  </h3>
                  <p style={{ fontSize: "0.85rem", margin: "0 0 8px", color: "#24292f" }}>
                    {item.whenToRead}
                  </p>
                </div>
                <div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 6 }}>
                    {item.tags.map((tagId) => {
                      const def = EXAMPLE_TAG_BY_ID.get(tagId);
                      const active = filter.selectedTags.includes(tagId);
                      return (
                        <button
                          key={tagId}
                          type="button"
                          data-card-tag={tagId}
                          aria-pressed={active}
                          onClick={() => onToggleTag?.(tagId)}
                          style={{
                            fontSize: "0.75rem",
                            padding: "1px 6px",
                            borderRadius: 10,
                            border: "1px solid #d0d7de",
                            cursor: "pointer",
                          }}
                        >
                          {def ? def.label[lang] : tagId}
                        </button>
                      );
                    })}
                  </div>
                  <div style={{ fontSize: "0.76rem", color: "#57606a" }}>
                    API: {item.apis.slice(0, 4).join(", ")}
                    {item.apis.length > 4 ? ` +${item.apis.length - 4}` : ""}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
