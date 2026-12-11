import { useEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import Behavon, { type SnapshotId, type TypedModelRef } from "behavon";
import type { MvaViewScreenPort } from "./mva";
import type { MvpDisplay, PassiveViewHost, ThermostatPresenterScreenPort } from "./mvp";
import type { ThermostatViewModelPort } from "./mvvm";

export interface MvPatternsViewProps {
  readonly presenter: TypedModelRef<ThermostatPresenterScreenPort>;
  readonly passiveViewHost: PassiveViewHost;
  readonly viewModel: TypedModelRef<ThermostatViewModelPort>;
  readonly mvaView: TypedModelRef<MvaViewScreenPort>;
}

type PatternId = "mvp" | "mvvm" | "mva";

interface PatternGuide {
  readonly id: PatternId;
  readonly title: string;
  readonly viewKnows: string;
  readonly updateMechanism: string;
  readonly testBenefit: string;
  readonly code: string;
}

const PATTERN_GUIDES: Readonly<Record<PatternId, PatternGuide>> = {
  mvp: {
    id: "mvp",
    title: "MVP (Passive View)",
    viewKnows: "Presenter(onLower / onRaise / onEcoPreset)만 알고 도메인(Thermostat)을 모름",
    updateMechanism: "Presenter가 useConnect로 도메인 변경을 받아 useEffect에서 view.render(display)를 명령형으로 푸시",
    testBenefit: "React 없이 { render(display) } 가짜 객체만 넘겨 Presenter를 단위 테스트 가능",
    code: [
      "// mvp.ts — Presenter가 Passive View 계약을 명령형으로 구동",
      "const slot = Behavon.useSlot(presenterPort, \"onThermostatChanged\", onThermostatChanged);",
      "Behavon.useConnect(thermostat.changed, slot);",
      "",
      "const display = Behavon.useMemo(() => toDisplay(state), [state]);",
      "Behavon.useEffect(() => {",
      "  view.render(display);",
      "}, [display, view]);",
    ].join("\n"),
  },
  mvvm: {
    id: "mvvm",
    title: "MVVM (ViewModel)",
    viewKnows: "ViewModel(view Snapshot + raise / lower)에만 선언적으로 바인딩",
    updateMechanism: "ViewModel이 useModel(thermostat)로 도메인 결과를 반응형 관찰하고 useSnapshot으로 발행",
    testBenefit: "Behavon.getSnapshot(viewModel.view)로 바인딩 상태와 파생 문구를 직접 검증",
    code: [
      "// mvvm.ts — useModel로 도메인을 관찰하고 바인딩용 Snapshot 발행",
      "const [state] = Behavon.useModel(thermostat);",
      "const viewState = Behavon.useMemo<MvvmViewState>(",
      "  () => ({",
      "    target: state.target,",
      "    ambient: state.ambient,",
      "    // ...나머지 파생 표시 필드",
      "  }),",
      "  [state],",
      ");",
      "",
      "const [, publish] = Behavon.useSnapshot(viewId);",
      "Behavon.useEffect(() => publish(viewState), [publish, viewState]);",
    ].join("\n"),
  },
  mva: {
    id: "mva",
    title: "MVA (Model-View-Adapter)",
    viewKnows: "MvaViewChannel(display Snapshot + adjust)만 알며 도메인·Adapter 모두 모름",
    updateMechanism: "ThermostatAdapter가 양쪽을 usePort로 꺼내 useConnect로 양방향 번역·중재",
    testBenefit: "Thermostat과 MvaViewChannel이 런타임에 서로를 알지 못하고 Adapter만 양쪽을 연결",
    code: [
      "// mva.ts — Adapter가 서로 모르는 Thermostat과 MvaViewChannel을 양방향 중재",
      "Behavon.useConnect(toView, viewChannel.show);",
      "Behavon.useConnect(thermostat.changed, fromThermostatSlot);",
      "Behavon.useConnect(viewChannel.adjust, fromViewSlot);",
    ].join("\n"),
  },
};

// --- Minimal TypeScript syntax highlighter (GitHub Light palette, zero dependencies) ---

const TOKEN_PATTERN =
  /(\/\/[^\n]*|"(?:[^"\\]|\\.)*"|\b(?:const|let|return|type|interface|import|from)\b|\bBehavon\b|\buse[A-Z][A-Za-z0-9]*\b|\b(?:true|false|undefined)\b)/g;

const TOKEN_COLORS = {
  comment: "#6e7781",
  string: "#0a3069",
  keyword: "#cf222e",
  behavon: "#0550ae",
  hook: "#8250df",
  literal: "#0550ae",
} as const;

function highlightLine(line: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  for (const match of line.matchAll(TOKEN_PATTERN)) {
    const start = match.index ?? 0;
    const text = match[0];
    if (start > lastIndex) nodes.push(line.slice(lastIndex, start));
    let style: CSSProperties | undefined;
    if (text.startsWith("//")) style = { color: TOKEN_COLORS.comment, fontStyle: "italic" };
    else if (text.startsWith("\"")) style = { color: TOKEN_COLORS.string };
    else if (text === "Behavon") style = { color: TOKEN_COLORS.behavon, fontWeight: 600 };
    else if (text.startsWith("use")) style = { color: TOKEN_COLORS.hook, fontWeight: 600 };
    else if (text === "true" || text === "false" || text === "undefined") style = { color: TOKEN_COLORS.literal };
    else style = { color: TOKEN_COLORS.keyword, fontWeight: 600 };
    nodes.push(<span key={key++} style={style}>{text}</span>);
    lastIndex = start + text.length;
  }
  if (lastIndex < line.length) nodes.push(line.slice(lastIndex));
  return nodes;
}

function HighlightedCode({ code }: { readonly code: string }) {
  const lines = code.split("\n");
  return (
    <pre
      style={{
        margin: "12px 0 0",
        padding: "12px 16px",
        background: "#f6f8fa",
        border: "1px solid #d0d7de",
        borderRadius: 8,
        overflowX: "auto",
        lineHeight: 1.6,
        fontSize: "0.86rem",
      }}
    >
      <code style={{ whiteSpace: "pre", overflowWrap: "normal", color: "#24292f" }}>
        {lines.map((line, index) => (
          <div key={index}>{line === "" ? "\u00A0" : highlightLine(line)}</div>
        ))}
      </code>
    </pre>
  );
}

// --- Clean SVG Architecture Diagrams ---

interface DiagramNode {
  readonly x: number;
  readonly width: number;
  readonly title: string;
  readonly subtitle: string;
  readonly fill: string;
  readonly stroke: string;
}

interface DiagramArrow {
  readonly x1: number;
  readonly x2: number;
  readonly y: number;
  readonly label: string;
  readonly kind: "command" | "update";
}

function DiagramSvg({
  nodes,
  arrows,
  ariaLabel,
}: {
  readonly nodes: readonly DiagramNode[];
  readonly arrows: readonly DiagramArrow[];
  readonly ariaLabel: string;
}) {
  return (
    <div
      style={{
        marginTop: 12,
        padding: "12px 14px",
        background: "#ffffff",
        border: "1px solid #d0d7de",
        borderRadius: 8,
      }}
    >
      <svg
        viewBox="0 0 780 144"
        role="img"
        aria-label={ariaLabel}
        style={{ width: "100%", height: "auto", display: "block", fontFamily: "system-ui, sans-serif" }}
      >
        <defs>
          <marker id="mv-arrow-cmd" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#0969da" />
          </marker>
          <marker id="mv-arrow-upd" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#1a7f37" />
          </marker>
        </defs>

        {nodes.map((node) => (
          <g key={node.title}>
            <rect
              x={node.x}
              y={36}
              width={node.width}
              height={72}
              rx={10}
              fill={node.fill}
              stroke={node.stroke}
              strokeWidth={1.5}
            />
            <text
              x={node.x + node.width / 2}
              y={66}
              textAnchor="middle"
              fontSize={13}
              fontWeight={700}
              fill="#1f2328"
            >
              {node.title}
            </text>
            <text
              x={node.x + node.width / 2}
              y={88}
              textAnchor="middle"
              fontSize={11}
              fill="#57606a"
            >
              {node.subtitle}
            </text>
          </g>
        ))}

        {arrows.map((arrow, index) => {
          const color = arrow.kind === "command" ? "#0969da" : "#1a7f37";
          const marker = arrow.kind === "command" ? "url(#mv-arrow-cmd)" : "url(#mv-arrow-upd)";
          const midX = (arrow.x1 + arrow.x2) / 2;
          const labelY = arrow.kind === "command" ? arrow.y - 8 : arrow.y + 16;
          return (
            <g key={index}>
              <line
                x1={arrow.x1}
                y1={arrow.y}
                x2={arrow.x2}
                y2={arrow.y}
                stroke={color}
                strokeWidth={1.8}
                markerEnd={marker}
              />
              <text x={midX} y={labelY} textAnchor="middle" fontSize={11} fontWeight={600} fill={color}>
                {arrow.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div style={{ display: "flex", gap: 16, fontSize: "0.78rem", color: "#57606a", marginTop: 4 }}>
        <span><span style={{ color: "#0969da", fontWeight: 700 }}>━━▶</span> 명령 / 입력 흐름</span>
        <span><span style={{ color: "#1a7f37", fontWeight: 700 }}>━━▶</span> 상태 갱신 / 표시 흐름</span>
      </div>
    </div>
  );
}

function PatternDiagram({ pattern }: { readonly pattern: PatternId }) {
  if (pattern === "mvp") {
    return (
      <DiagramSvg
        ariaLabel="MVP 구조 다이어그램"
        nodes={[
          { x: 16, width: 170, title: "Passive View", subtitle: "render(display) 수신", fill: "#eff6ff", stroke: "#93c5fd" },
          { x: 300, width: 185, title: "ThermostatPresenter", subtitle: "표시 포맷 + 명령 전달", fill: "#fefce8", stroke: "#facc15" },
          { x: 595, width: 170, title: "Thermostat", subtitle: "공유 도메인 Model", fill: "#ecfdf5", stroke: "#6ee7b7" },
        ]}
        arrows={[
          { x1: 186, x2: 296, y: 54, label: "onRaise / onEco", kind: "command" },
          { x1: 485, x2: 591, y: 54, label: "step / setTarget", kind: "command" },
          { x1: 595, x2: 489, y: 92, label: "changed (useConnect)", kind: "update" },
          { x1: 300, x2: 190, y: 92, label: "view.render() 푸시", kind: "update" },
        ]}
      />
    );
  }
  if (pattern === "mvvm") {
    return (
      <DiagramSvg
        ariaLabel="MVVM 구조 다이어그램"
        nodes={[
          { x: 16, width: 170, title: "React View", subtitle: "useSyncExternalStore", fill: "#eff6ff", stroke: "#93c5fd" },
          { x: 300, width: 185, title: "ThermostatViewModel", subtitle: "useModel + useSnapshot", fill: "#f5f3ff", stroke: "#c4b5fd" },
          { x: 595, width: 170, title: "Thermostat", subtitle: "공유 도메인 Model", fill: "#ecfdf5", stroke: "#6ee7b7" },
        ]}
        arrows={[
          { x1: 186, x2: 296, y: 54, label: "raise / lower", kind: "command" },
          { x1: 485, x2: 591, y: 54, label: "step()", kind: "command" },
          { x1: 595, x2: 489, y: 92, label: "output (useModel)", kind: "update" },
          { x1: 300, x2: 190, y: 92, label: "Snapshot 바인딩", kind: "update" },
        ]}
      />
    );
  }
  return (
    <DiagramSvg
      ariaLabel="MVA 구조 다이어그램"
      nodes={[
        { x: 8, width: 135, title: "React View", subtitle: "채널만 구독", fill: "#eff6ff", stroke: "#93c5fd" },
        { x: 205, width: 145, title: "MvaViewChannel", subtitle: "도메인 모름", fill: "#f0f9ff", stroke: "#7dd3fc" },
        { x: 418, width: 155, title: "ThermostatAdapter", subtitle: "양방향 useConnect", fill: "#fff7ed", stroke: "#fdba74" },
        { x: 635, width: 137, title: "Thermostat", subtitle: "View 모름", fill: "#ecfdf5", stroke: "#6ee7b7" },
      ]}
      arrows={[
        { x1: 143, x2: 201, y: 54, label: "adjust", kind: "command" },
        { x1: 350, x2: 414, y: 54, label: "Signal", kind: "command" },
        { x1: 573, x2: 631, y: 54, label: "step", kind: "command" },
        { x1: 635, x2: 577, y: 92, label: "changed", kind: "update" },
        { x1: 418, x2: 354, y: 92, label: "show", kind: "update" },
        { x1: 205, x2: 147, y: 92, label: "Snapshot", kind: "update" },
      ]}
    />
  );
}

// --- Interactive Panels ---

function useView<Value>(id: SnapshotId<Value>): Value | undefined {
  return useSyncExternalStore(Behavon.subscribe(id), Behavon.getSnapshot(id));
}

function cardStyle(active: boolean): CSSProperties {
  return {
    padding: "12px 14px",
    borderRadius: 8,
    border: active ? "2px solid #0969da" : "1px solid #d0d7de",
    background: active ? "#f0f6ff" : "#ffffff",
  };
}

const buttonRowStyle: CSSProperties = {
  display: "flex",
  gap: 6,
  flexWrap: "wrap",
  marginTop: 8,
};

function MvpPanel({
  presenter,
  passiveViewHost,
  active,
  onTrigger,
}: {
  readonly presenter: TypedModelRef<ThermostatPresenterScreenPort>;
  readonly passiveViewHost: PassiveViewHost;
  readonly active: boolean;
  readonly onTrigger: (trace: string) => void;
}) {
  const [display, setDisplay] = useState<MvpDisplay | undefined>(() => passiveViewHost.current());
  useEffect(() => passiveViewHost.attach(setDisplay), [passiveViewHost]);
  if (display === undefined) return null;
  return (
    <section aria-label="MVP (Passive View)" data-active={active} style={cardStyle(active)}>
      <h3 style={{ margin: "0 0 6px" }}>MVP (Passive View)</h3>
      <p style={{ margin: 0, fontWeight: 600 }}>{display.targetText} — {display.statusText}</p>
      <div style={buttonRowStyle}>
        <button
          type="button"
          disabled={!display.canLower}
          onClick={() => {
            onTrigger("MVP: presenter.onLower() → Thermostat.step(-1) → view.render() 푸시 + 세 패턴 동기화");
            presenter.onLower();
          }}
        >
          -1°C
        </button>
        <button
          type="button"
          disabled={!display.canRaise}
          onClick={() => {
            onTrigger("MVP: presenter.onRaise() → Thermostat.step(+1) → view.render() 푸시 + 세 패턴 동기화");
            presenter.onRaise();
          }}
        >
          +1°C
        </button>
        <button
          type="button"
          onClick={() => {
            onTrigger("MVP: presenter.onEcoPreset() → Thermostat.setTarget(19) → view.render() 푸시 + 세 패턴 동기화");
            presenter.onEcoPreset();
          }}
        >
          절전 (19°C)
        </button>
      </div>
    </section>
  );
}

function MvvmPanel({
  viewModel,
  active,
  onTrigger,
}: {
  readonly viewModel: TypedModelRef<ThermostatViewModelPort>;
  readonly active: boolean;
  readonly onTrigger: (trace: string) => void;
}) {
  const view = useView(viewModel.view);
  if (view === undefined) return null;
  return (
    <section aria-label="MVVM (ViewModel)" data-active={active} style={cardStyle(active)}>
      <h3 style={{ margin: "0 0 6px" }}>MVVM (ViewModel)</h3>
      <p style={{ margin: 0, fontWeight: 600 }}>{view.target}°C ({view.modeLabel}) — {view.deltaText}</p>
      <div style={buttonRowStyle}>
        <button
          type="button"
          disabled={!view.canLower}
          onClick={() => {
            onTrigger("MVVM: viewModel.lower() → Thermostat.step(-1) → useModel 재평가 → useSnapshot 발행");
            viewModel.lower();
          }}
        >
          -1°C
        </button>
        <button
          type="button"
          disabled={!view.canRaise}
          onClick={() => {
            onTrigger("MVVM: viewModel.raise() → Thermostat.step(+1) → useModel 재평가 → useSnapshot 발행");
            viewModel.raise();
          }}
        >
          +1°C
        </button>
      </div>
    </section>
  );
}

function MvaPanel({
  mvaView,
  active,
  onTrigger,
}: {
  readonly mvaView: TypedModelRef<MvaViewScreenPort>;
  readonly active: boolean;
  readonly onTrigger: (trace: string) => void;
}) {
  const display = useView(mvaView.display);
  if (display === undefined) return null;
  return (
    <section aria-label="MVA (Adapter)" data-active={active} style={cardStyle(active)}>
      <h3 style={{ margin: "0 0 6px" }}>MVA (Adapter)</h3>
      <p style={{ margin: 0, fontWeight: 600 }}>{display.heading} — {display.detail}</p>
      <div style={buttonRowStyle}>
        <button
          type="button"
          disabled={!display.canLower}
          onClick={() => {
            onTrigger("MVA: mvaView.adjust(-1) → ThermostatAdapter 중재 → Thermostat.step(-1) → Adapter → mvaView.show");
            mvaView.adjust(-1);
          }}
        >
          -1°C
        </button>
        <button
          type="button"
          disabled={!display.canRaise}
          onClick={() => {
            onTrigger("MVA: mvaView.adjust(+1) → ThermostatAdapter 중재 → Thermostat.step(+1) → Adapter → mvaView.show");
            mvaView.adjust(1);
          }}
        >
          +1°C
        </button>
      </div>
    </section>
  );
}

export function MvPatternsView({ presenter, passiveViewHost, viewModel, mvaView }: MvPatternsViewProps) {
  const [selected, setSelected] = useState<PatternId>("mvp");
  const [lastTrace, setLastTrace] = useState<string>(
    "어느 패널의 버튼을 눌러도 같은 Thermostat 인스턴스를 통해 세 패턴이 동시에 갱신됩니다.",
  );
  const guide = PATTERN_GUIDES[selected];

  return (
    <main style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: 12 }}>
        <MvpPanel
          presenter={presenter}
          passiveViewHost={passiveViewHost}
          active={selected === "mvp"}
          onTrigger={(trace) => {
            setSelected("mvp");
            setLastTrace(trace);
          }}
        />
        <MvvmPanel
          viewModel={viewModel}
          active={selected === "mvvm"}
          onTrigger={(trace) => {
            setSelected("mvvm");
            setLastTrace(trace);
          }}
        />
        <MvaPanel
          mvaView={mvaView}
          active={selected === "mva"}
          onTrigger={(trace) => {
            setSelected("mva");
            setLastTrace(trace);
          }}
        />
      </div>

      <section
        aria-label="선택한 패턴 구조와 코드"
        style={{
          padding: "16px 18px",
          borderRadius: 8,
          border: "1px solid #d0d7de",
          background: "#ffffff",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <h3 style={{ margin: 0 }}>구조 및 코드 비교</h3>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(["mvp", "mvvm", "mva"] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={selected === id}
                onClick={() => setSelected(id)}
                style={{ padding: "4px 10px", borderRadius: 6, border: "1px solid #d0d7de", cursor: "pointer" }}
              >
                {PATTERN_GUIDES[id].title}
              </button>
            ))}
          </div>
        </div>

        <p
          role="status"
          style={{
            margin: "12px 0 0",
            padding: "8px 12px",
            borderRadius: 6,
            background: "#f6f8fa",
            border: "1px solid #e1e4e8",
            fontSize: "0.88rem",
            color: "#24292f",
          }}
        >
          {lastTrace}
        </p>

        <h4 style={{ margin: "14px 0 8px", fontSize: "0.98rem" }}>{guide.title}</h4>
        <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6, fontSize: "0.9rem" }}>
          <li><strong>View가 아는 대상</strong>: {guide.viewKnows}</li>
          <li><strong>갱신 경로</strong>: {guide.updateMechanism}</li>
          <li><strong>테스트 특성</strong>: {guide.testBenefit}</li>
        </ul>

        <PatternDiagram pattern={selected} />
        <HighlightedCode code={guide.code} />
      </section>
    </main>
  );
}
