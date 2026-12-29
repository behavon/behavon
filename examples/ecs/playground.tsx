/// <reference types="vite/client" />
import { useCallback, useEffect, useRef, useState } from "react";
import { flockSystems, scenes, type FlockSystem, type Input, type Scene } from "./scenes";
import { createWorld, strategies, type Frame, type Strategy } from "./world";
import "./playground.css";
import { compareCheckpoint } from "./compare";
import { tasks, observeTask } from "./tasks";

const copy = {
  en: {
    title: "ECS playground", scene: "Scene", strategy: "Update strategy", load: "Initial load",
    step: "Step", play: "Play", pause: "Pause", reset: "Reset", tick: "Tick",
    time: "Last tick", save: "Save checkpoint", restore: "Restore checkpoint", saved: "Saved at tick",
    center: "Center", radius: "Radius", controls: "Scene controls", error: "Tick failed.",
    active: "Active", capacity: "Slots", crossed: "Arrived", inbound: "Approaching",
    stock: "Stock", consumed: "Consumed", stateMode: "State change method", speed: "Playback",
    paced: "Slow", fast: "Animation frame", order: "System order", add: "Register", remove: "Unregister",
    earlier: "Move earlier",
    modes: { activation: "Activation", attachment: "Component attachment", value: "Component value" },
    actions: {
      toggle: "Toggle region", left: "Move left", right: "Move right", up: "Move up", down: "Move down",
      spawn: "Spawn", kick: "Kick", despawn: "Remove boid", attach: "Attach movement", detach: "Detach movement",
      signal: "Change signal", burst: "Emit burst", bottleneck: "Change bottleneck",
    },
    rules: { separation: "Separation", alignment: "Alignment", cohesion: "Cohesion" },
    scenes: {
      state: ["StateChange", "Toggle activity around a point on the number line. Active entities rotate."],
      kick: ["Kickball", "Move the player and kick balls into the obstacle. Balls slow down and expire."],
      boids: ["Boids ecosystem", "Change the steering rules and watch a flock share space and food."],
      traffic: ["Traffic", "Change the signal to watch queued cars resume moving."],
      factory: ["Factory logistics", "Adjust the bottleneck to see how stock accumulates along the route."],
      particles: ["Particles", "Emit particles and watch their positions change until they expire."],
      life: ["Conway’s Game of Life", "Each tick advances the grid by one generation."],
      crowd: ["Crowd", "Watch pedestrians negotiate obstacles and pass through the exit."],
    },
  },
  ko: {
    title: "ECS 실험실", scene: "시뮬레이션", strategy: "갱신 전략", load: "초기 부하",
    step: "한 틱 실행", play: "재생", pause: "일시 정지", reset: "초기화", tick: "틱",
    time: "최근 틱 소요 시간", save: "체크포인트 저장", restore: "체크포인트 복원", saved: "저장한 틱",
    center: "중심", radius: "반경", controls: "시뮬레이션 조작", error: "틱 실행에 실패했습니다.",
    active: "활성", capacity: "슬롯", crossed: "도착", inbound: "접근 중",
    stock: "재고", consumed: "소비 완료", stateMode: "상태 전환 방식", speed: "재생 속도",
    paced: "느리게", fast: "애니메이션 프레임", order: "시스템 순서", add: "등록", remove: "등록 해제",
    earlier: "앞으로 이동",
    modes: { activation: "활성 상태", attachment: "컴포넌트 부착", value: "컴포넌트 값" },
    actions: {
      toggle: "영역 전환", left: "왼쪽 이동", right: "오른쪽 이동", up: "위쪽 이동", down: "아래쪽 이동",
      spawn: "생성", kick: "공 차기", despawn: "보이드 제거", attach: "이동 부착", detach: "이동 제거",
      signal: "신호 전환", burst: "파티클 방출", bottleneck: "병목 변경",
    },
    rules: { separation: "분리", alignment: "정렬", cohesion: "응집" },
    scenes: {
      state: ["상태 전환", "수직선의 한 점을 중심으로 개체의 활성 상태를 전환합니다. 활성 개체는 회전합니다."],
      kick: ["킥볼", "플레이어를 움직이고 장애물 쪽으로 공을 차세요. 공은 느려지다 사라집니다."],
      boids: ["보이드 생태계", "조향 규칙을 바꾸고 무리가 공간과 먹이를 공유하는 모습을 보세요."],
      traffic: ["교통", "신호를 바꾸면 대기 중인 차량이 다시 움직입니다."],
      factory: ["공장 물류", "병목을 바꾸면 운송 경로에 재고가 쌓이는 양이 달라집니다."],
      particles: ["파티클", "파티클을 방출해 움직이다 사라지는 과정을 보세요."],
      life: ["콘웨이의 생명 게임", "한 틱마다 격자가 다음 세대로 갱신됩니다."],
      crowd: ["군중", "보행자가 장애물을 피해 출구를 통과하는 모습을 보세요."],
    },
  },
};

const actions = {
  state: ["toggle"],
  kick: ["left", "right", "up", "down", "spawn", "kick"],
  boids: ["spawn", "despawn", "attach", "detach"],
  traffic: ["signal"],
  factory: ["bottleneck"],
  particles: ["burst"],
  life: [],
  crowd: [],
} as const satisfies Record<Scene, readonly (keyof typeof copy.en.actions)[]>;
const defaultRules = { separation: true, alignment: true, cohesion: true };
const stateModes = ["activation", "attachment", "value"] as const;
type StateMode = typeof stateModes[number];
interface Configuration { scene: Scene; load: number; strategy: Strategy }
interface Run { world: ReturnType<typeof createWorld>; busy: boolean }
interface Checkpoint {
  config: Configuration;
  frame: Frame;
  rules: typeof defaultRules;
  order: readonly FlockSystem[];
  stateMode: StateMode;
  center: number;
  radius: number;
  taskStart: Frame;
}

function Field({ frame, config, center, radius, labels, elapsed, taskStart, language }: {
  taskStart: Frame | undefined;
  language: "ko" | "en";
  frame: Frame | undefined;
  config: Configuration;
  center: number;
  radius: number;
  labels: (typeof copy)["en" | "ko"];
  elapsed: number | undefined;
}) {
  const { scene, load } = config;
  const gridSide = Math.max(6, Math.ceil(Math.sqrt(load)));
  const xMin = scene === "traffic" ? Math.min(0, 5 - Math.ceil((load - 1) / 2))
    : scene === "crowd" ? Math.min(0, 4 - Math.floor((load - 1) / 5)) : 0;
  const xMax = scene === "state" ? load : 10;
  const xPosition = (x: number) => (x - xMin + 0.5) / (xMax - xMin + 1) * 100;
  const yPosition = (y: number) => (y + 0.5) / 11 * 100;
  const rows = frame?.rows ?? [];
  const showsApproach = scene === "traffic" || scene === "crowd";
  let active = 0;
  let approaching = 0;
  const task = frame && taskStart ? observeTask(scene, taskStart, frame) : undefined;
  const entities = rows.map((row, index) => {
    task?.row(row, index);
    if (row.active) {
      active++;
      if (showsApproach && row.x < 0) approaching++;
    }
    if (row.active === false && scene !== "state" && scene !== "life" && row.kind !== "signal") return null;
    const x = scene === "life" ? (row.x + 0.5) / gridSide * 100 : xPosition(row.x);
    const y = scene === "state" ? 50 : scene === "life" ? (row.y + 0.5) / gridSide * 100 : yPosition(row.y);
    return (
      <span key={row.id} className="ecs-entity" data-kind={row.kind} data-active={row.active}
        style={{ left: `${x}%`, top: `${y}%`, rotate: `${row.angle ?? 0}rad` }} />
    );
  });
  return (
    <>
      {task && <p data-ecs-task role="status">{tasks[scene][language]} {task.result().ticks} {labels.tick} · {task.result().passed ? (language === "ko" ? "달성" : "Achieved") : (language === "ko" ? "진행 중" : "In progress")}</p>}
      {task && scene === "factory" && <p>{language === "ko" ? "처리량/틱 · 대기 · 유휴 · 미처리" : "Throughput/tick · waiting · idle · unprocessed"}: {task.result().throughput.toFixed(2)} · {task.result().waiting} · {task.result().idle} · {task.result().unprocessed}</p>}
      <div className="ecs-field" data-scene={scene} aria-hidden="true">
        {scene === "state" && (
          <span className="ecs-region" style={{
            left: `${xPosition(Math.max(-0.5, center - radius - 0.5))}%`,
            width: `${xPosition(Math.min(xMax + 0.5, center + radius + 0.5)) - xPosition(Math.max(-0.5, center - radius - 0.5))}%`,
          }} />
        )}
        {scene === "kick" && <span className="ecs-wall" style={{ left: `${xPosition(5)}%`, top: `${yPosition(3)}%`, height: `${yPosition(7) - yPosition(3)}%` }} />}
        {scene === "crowd" && (
          <>
            <span className="ecs-wall" style={{ left: `${xPosition(5)}%`, top: 0, height: `${yPosition(4.5)}%` }} />
            <span className="ecs-wall" style={{ left: `${xPosition(5)}%`, top: `${yPosition(5.5)}%`, bottom: 0 }} />
          </>
        )}
        {entities}
      </div>
      <dl className="ecs-stats">
        <div><dt>{labels.tick}</dt><dd data-ecs-tick>{frame?.tick ?? 0}</dd></div>
        <div><dt>{labels.active} / {labels.capacity}</dt><dd>{active} / {rows.length}</dd></div>
        <div><dt>{labels.time}</dt><dd>{elapsed === undefined ? "—" : `${elapsed.toFixed(2)} ms`}</dd></div>
        {showsApproach && <div><dt>{labels.inbound}</dt><dd>{approaching}</dd></div>}
        {scene === "crowd" && <div><dt>{labels.crossed}</dt><dd>{rows.length - active}</dd></div>}
        {scene === "factory" && (
          <>
            <div><dt>{labels.stock}</dt><dd>{rows[0]?.count ?? 0}</dd></div>
            <div><dt>{labels.consumed}</dt><dd>{rows.at(-1)?.count ?? 0}</dd></div>
          </>
        )}
      </dl>
    </>
  );
}

export function EcsPlayground({ language }: { language: "en" | "ko" }) {
  const labels = copy[language];
  const [config, setConfig] = useState<Configuration>({ scene: "state", load: 16, strategy: "plain" });
  const [frame, setFrame] = useState<Frame>();
  const [taskStart, setTaskStart] = useState<Frame>();
  const [comparing, setComparing] = useState(false);
  const [comparison, setComparison] = useState<Awaited<ReturnType<typeof compareCheckpoint>>>();
  const comparisonToken = useRef(0);
  const [checkpoint, setCheckpoint] = useState<Checkpoint>();
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState<number>();
  const [failed, setFailed] = useState(false);
  const [center, setCenter] = useState(5);
  const [radius, setRadius] = useState(2);
  const [rules, setRules] = useState(defaultRules);
  const [order, setOrder] = useState<readonly FlockSystem[]>(flockSystems);
  const [stateMode, setStateMode] = useState<StateMode>("activation");
  const [fast, setFast] = useState(false);
  const run = useRef<Run>(null);

  const replace = useCallback((next: Configuration, initial?: Frame) => {
    const world = createWorld(next.scene, next.load, next.strategy, initial);
    run.current?.world.dispose();
    run.current = { world, busy: false };
    setConfig(next);
    setFrame(world.read());
    setTaskStart(initial ?? world.read());
    comparisonToken.current++;
    setComparing(false);
    setComparison(undefined);
    setPlaying(false);
    setBusy(false);
    setFailed(false);
    setElapsed(undefined);
    setCenter((current) => Math.min(current, next.load));
    setRadius((current) => Math.min(current, next.load));
  }, []);

  useEffect(() => {
    replace({ scene: "state", load: 16, strategy: "plain" });
    return () => {
      run.current?.world.dispose();
      run.current = null;
      comparisonToken.current++;
    };
  }, [replace]);

  const tick = useCallback(async (input: Input = {}) => {
    const current = run.current;
    if (!current || current.busy) return;
    current.busy = true;
    setBusy(true);
    setFailed(false);
    const started = performance.now();
    try {
      const next = await current.world.tick(config.scene === "boids" ? { ...rules, systemOrder: order, ...input }
        : config.scene === "state" ? { stateMode, ...input } : input);
      if (run.current === current) {
        setFrame(next);
        setElapsed(performance.now() - started);
      }
    } catch {
      if (run.current === current) {
        setFailed(true);
        setPlaying(false);
      }
    } finally {
      current.busy = false;
      if (run.current === current) setBusy(false);
    }
  }, [config.scene, order, rules, stateMode]);

  useEffect(() => {
    if (!playing || busy) return;
    if (fast) {
      const animation = requestAnimationFrame(() => void tick());
      return () => cancelAnimationFrame(animation);
    }
    const timer = setTimeout(() => void tick(), 150);
    return () => clearTimeout(timer);
  }, [busy, fast, frame, playing, tick]);

  function restore() {
    if (!checkpoint) return;
    replace({ ...checkpoint.config, strategy: config.strategy }, checkpoint.frame);
    setTaskStart(checkpoint.taskStart);
    setRules(checkpoint.rules);
    setOrder(checkpoint.order);
    setStateMode(checkpoint.stateMode);
    setCenter(checkpoint.center);
    setRadius(checkpoint.radius);
  }

  async function compare() {
    if (!checkpoint || comparing) return;
    const token = ++comparisonToken.current;
    setPlaying(false);
    setComparing(true);
    setComparison(undefined);
    setFailed(false);
    const input: Input = checkpoint.config.scene === "state"
      ? {stateMode: checkpoint.stateMode}
      : checkpoint.config.scene === "boids" ? {...checkpoint.rules, systemOrder: checkpoint.order} : {};
    try {
      const result = await compareCheckpoint(checkpoint.config.scene, checkpoint.config.load, checkpoint.frame, [input,input,input,input,input]);
      if (comparisonToken.current === token) setComparison(result);
    } catch {
      if (comparisonToken.current === token) setFailed(true);
    } finally {
      if (comparisonToken.current === token) setComparing(false);
    }
  }

  function moveEarlier(index: number) {
    const next = [...order];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    setOrder(next);
  }

  return (
    <section className="ecs-playground">
      <header>
        <h2>{labels.title}</h2>
        <p>{labels.scenes[config.scene][1]}</p>
      </header>
      <fieldset disabled={comparing}>
      <div className="ecs-settings">
        <label>{labels.scene}
          <select value={config.scene} onChange={(event) => replace({ ...config, scene: event.target.value as Scene })}>
            {scenes.map((scene) => <option key={scene} value={scene}>{labels.scenes[scene][0]}</option>)}
          </select>
        </label>
        <label>{labels.strategy}
          <select value={config.strategy} onChange={(event) => replace({ ...config, strategy: event.target.value as Strategy })}>
            {strategies.map((strategy) => <option key={strategy}>{strategy}</option>)}
          </select>
        </label>
        <label>{labels.load}
          <select value={config.load} onChange={(event) => replace({ ...config, load: Number(event.target.value) })}>
            {[16, 48, 96].map((load) => <option key={load}>{load}</option>)}
          </select>
        </label>
        <label>{labels.speed}
          <select value={fast ? "fast" : "paced"} onChange={(event) => setFast(event.target.value === "fast")}>
            <option value="paced">{labels.paced}</option>
            <option value="fast">{labels.fast}</option>
          </select>
        </label>
      </div>
      <Field frame={frame} config={config} center={center} radius={radius} labels={labels} elapsed={elapsed} taskStart={taskStart} language={language} />
      {failed && <p role="alert">{labels.error}</p>}
      <div className="ecs-buttons">
        <button type="button" disabled={busy || playing} onClick={() => void tick()}>{labels.step}</button>
        <button type="button" onClick={() => setPlaying(!playing)}>{playing ? labels.pause : labels.play}</button>
        <button type="button" onClick={() => replace(config)}>{labels.reset}</button>
      </div>
      {actions[config.scene].length > 0 && (
        <fieldset>
          <legend>{labels.controls}</legend>
          {config.scene === "state" && (
            <div className="ecs-settings">
              <label>{labels.center}<input type="number" min={0} max={config.load} value={center} onChange={(event) => setCenter(Math.max(0, Math.min(config.load, Number(event.target.value))))} /></label>
              <label>{labels.radius}<input type="number" min={0} max={config.load} value={radius} onChange={(event) => setRadius(Math.max(0, Math.min(config.load, Number(event.target.value))))} /></label>
              <label>{labels.stateMode}
                <select value={stateMode} onChange={(event) => setStateMode(event.target.value as StateMode)}>
                  {stateModes.map((mode) => <option key={mode} value={mode}>{labels.modes[mode]}</option>)}
                </select>
              </label>
            </div>
          )}
          {config.scene === "boids" && (
            <fieldset>
              <legend>{labels.order}</legend>
              <ol className="ecs-systems">
                {order.map((rule, index) => (
                  <li key={rule}>
                    <label><input type="checkbox" checked={rules[rule]} onChange={(event) => setRules({ ...rules, [rule]: event.target.checked })} />{labels.rules[rule]}</label>
                    <button type="button" aria-label={`${labels.earlier} · ${labels.rules[rule]}`} disabled={index === 0} onClick={() => moveEarlier(index)}>{labels.earlier}</button>
                    <button type="button" aria-label={`${labels.remove} · ${labels.rules[rule]}`} onClick={() => setOrder(order.filter((item) => item !== rule))}>{labels.remove}</button>
                  </li>
                ))}
              </ol>
              <div className="ecs-buttons">
                {flockSystems.filter((rule) => !order.includes(rule)).map((rule) => (
                  <button key={rule} type="button" onClick={() => setOrder([...order, rule])}>{labels.add} · {labels.rules[rule]}</button>
                ))}
              </div>
            </fieldset>
          )}
          <div className="ecs-buttons">
            {actions[config.scene].map((action) => (
              <button key={action} type="button" disabled={busy} onClick={() => void tick({ action, center, radius })}>{labels.actions[action]}</button>
            ))}
          </div>
        </fieldset>
      )}
      <div className="ecs-buttons">
        <button type="button" disabled={!frame || busy} onClick={() => frame && setCheckpoint({ config, frame, rules, order, stateMode, center, radius, taskStart: taskStart ?? frame })}>{labels.save}</button>
        <button type="button" disabled={!checkpoint} onClick={restore}>{labels.restore}</button>
        <button type="button" disabled={!checkpoint || busy || playing} onClick={() => void compare()}>{language === "ko" ? "5틱 네 전략 비교" : "Compare four strategies for 5 ticks"}</button>
        {checkpoint && <span>{labels.saved} {checkpoint.frame.tick}</span>}
      </div>
      </fieldset>
      {comparing && <p role="status">{language === "ko" ? "비교 중" : "Comparing"}</p>}
      {comparison && <div data-ecs-comparison role="status">
        <p>{comparison.difference
          ? `${comparison.difference.strategy} · ${labels.tick} ${comparison.difference.tick} · ID ${comparison.difference.id} · ${comparison.difference.field} · ${language === "ko" ? "기대/실제" : "Expected/actual"}: ${String(comparison.difference.expected)} / ${String(comparison.difference.actual)}`
          : (language === "ko" ? "5틱 상태 일치" : "States match at all 5 ticks")}</p>
        <p>{language === "ko" ? "완료시간 5틱 평균 · 마지막 틱 행/열 기록" : "Mean completion time over 5 ticks · last tick row/column records"}</p>
        {comparison.strategies.map(row => <p key={row.strategy}>{row.strategy}: {row.averageMs.toFixed(2)} ms · {row.dirty ? row.dirty.slots.length : (language === "ko" ? "미지원" : "Unsupported")} / {row.dirty?.columns ? Object.entries(row.dirty.columns).map(([name, slots]) => `${name}:${slots.length}`).join(", ") || "0" : "—"}</p>)}
      </div>}
    </section>
  );
}
