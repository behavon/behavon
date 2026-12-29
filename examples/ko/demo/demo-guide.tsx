import { EXAMPLE_PURPOSE_LABELS } from "../../example-purpose";
import { EXAMPLE_TAG_BY_ID, type ExampleTagId } from "../../catalog";
import type { DemoCase } from "./cases";

export interface DemoGuideViewProps {
  readonly demoCase: DemoCase;
  readonly allCases?: readonly DemoCase[];
  readonly onSelectCase?: (id: string) => void;
  readonly onFilterApi?: (api: string) => void;
  readonly onSelectTag?: (tag: ExampleTagId) => void;
}

const TIER_LABEL = {
  basic: "Basic · 기능별 기초",
  integrated: "Integrated · 간단한 통합",
  showcase: "Showcase · 테마별 응용",
} as const;

/** The guide of one case: answers why to enter, shows tags/files, and answers the 6 learning questions. */
export function DemoGuideView({
  demoCase,
  allCases,
  onSelectCase,
  onFilterApi,
  onSelectTag,
}: DemoGuideViewProps) {
  const { guide } = demoCase;
  const labelOf = (id: string) => allCases?.find((item) => item.id === id)?.label ?? id;

  const renderCaseLink = (id: string) => (
    <a
      key={id}
      href={`#${id}`}
      data-case-link={id}
      onClick={(event) => {
        if (onSelectCase !== undefined) {
          event.preventDefault();
          onSelectCase(id);
        }
      }}
      style={{ marginRight: 8 }}
    >
      <code>{id}</code> ({labelOf(id)})
    </a>
  );

  return (
    <aside data-guide data-tier={demoCase.tier}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 8, marginTop: 8 }}>
        <code style={{ background: "#eaeef2", padding: "1px 6px", borderRadius: 4 }}>{demoCase.id}</code>
        <strong style={{ fontSize: "1.05rem" }}>{demoCase.label}</strong>
      </div>
      <div data-guide-purpose>{EXAMPLE_PURPOSE_LABELS[demoCase.purpose].ko}</div>
      <p style={{ margin: "6px 0" }}>{guide.summary}</p>
      <div data-guide-meta style={{ fontSize: "0.9rem", margin: "8px 0", display: "grid", gap: 4 }}>
        <div data-guide-when>
          <strong>언제 보는가</strong>: <span>{demoCase.whenToRead}</span>
        </div>
        {demoCase.tags.length > 0 ? (
          <div data-guide-tags>
            <strong>테마 키워드</strong>:{" "}
            {demoCase.tags.map((tagId) => {
              const label = EXAMPLE_TAG_BY_ID.get(tagId)?.label.ko ?? tagId;
              return (
                <button
                  key={tagId}
                  type="button"
                  data-tag-chip={tagId}
                  onClick={() => onSelectTag?.(tagId)}
                  style={{
                    marginRight: 4,
                    fontSize: "0.8rem",
                    padding: "1px 7px",
                    borderRadius: 10,
                    border: "1px solid #afb8c1",
                    background: "#fff",
                    cursor: onSelectTag !== undefined ? "pointer" : "default",
                  }}
                >
                  #{label}
                </button>
              );
            })}
          </div>
        ) : null}
        <div>
          <strong>분류</strong>: <span>{TIER_LABEL[demoCase.tier]}</span> · <strong>주제</strong>:{" "}
          <span>{demoCase.topic}</span>
          {demoCase.environment === "node-simulated" ? (
            <span data-env="node-simulated"> · 환경: 브라우저 시뮬레이션 (Node 원본 제공)</span>
          ) : null}
        </div>
        {demoCase.entryFiles.length > 0 ? (
          <div data-guide-files>
            <strong>핵심 소스</strong>:{" "}
            {demoCase.entryFiles.map((file, index) => (
              <code key={file} style={{ marginRight: 8, fontSize: "0.83rem" }}>
                examples/{file}
                {index < demoCase.entryFiles.length - 1 ? "," : ""}
              </code>
            ))}
          </div>
        ) : null}
        <div>
          <strong>1. 목적</strong>: <span>{guide.summary}</span>
        </div>
        {demoCase.apis.length > 0 ? (
          <div data-guide-apis>
            <strong>2. 사용 기능</strong>:{" "}
            {demoCase.apis.map((api) =>
              onFilterApi !== undefined ? (
                <button
                  key={api}
                  type="button"
                  data-api-tag={api}
                  onClick={() => onFilterApi(api)}
                  style={{ marginRight: 4, fontSize: "0.82rem", padding: "1px 6px" }}
                >
                  {api}
                </button>
              ) : (
                <code key={api} style={{ marginRight: 6 }}>
                  {api}
                </code>
              ),
            )}
          </div>
        ) : null}
        <div data-guide-prereqs>
          <strong>3. 선행 지식</strong>:{" "}
          {demoCase.prerequisites.length === 0
            ? "없음 (첫 실습으로 바로 시작할 수 있습니다)"
            : demoCase.prerequisites.map(renderCaseLink)}
        </div>
      </div>

      <h2>4. 실행과 관찰 (해 볼 것)</h2>
      <ol>
        {guide.steps.map((step, index) => (
          <li key={index}>{step}</li>
        ))}
      </ol>

      {demoCase.tryChanging !== "" ? (
        <div data-guide-try style={{ marginTop: 8, fontSize: "0.92rem" }}>
          <strong>5. 직접 해보기</strong>: <span>{demoCase.tryChanging}</span>
        </div>
      ) : null}

      <div data-guide-related style={{ marginTop: 6, fontSize: "0.92rem" }}>
        <strong>6. 관련 예제</strong>:{" "}
        {demoCase.related.length === 0 ? "없음" : demoCase.related.map(renderCaseLink)}
      </div>

      <details>
        <summary>왜 그렇게 되는가</summary>
        {guide.why.map((item, index) => (
          <div key={index}>
            <pre>
              <code>{item.code}</code>
            </pre>
            <p>{item.text}</p>
          </div>
        ))}
      </details>
    </aside>
  );
}
