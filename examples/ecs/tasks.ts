import type { Entity, Scene } from "./scenes";
import type { Frame } from "./world";
export const tasks: Record<Scene, {ko:string;en:string}> = {
 state:{ko:"영역 전환 후 활성 개체의 회전을 확인하세요.",en:"Toggle a region and observe active rotation."},
 kick:{ko:"공을 차서 장애물 반사를 확인하세요.",en:"Kick a ball and observe reflection."},
 boids:{ko:"조향 규칙을 바꾸고 에너지 변화를 확인하세요.",en:"Change steering rules and observe energy."},
 traffic:{ko:"신호를 바꿔 차량의 정지선 통과를 확인하세요.",en:"Change the signal and observe cars crossing."},
 factory:{ko:"8틱 과제: 앞 6틱 병목, 뒤 2틱 해제. 생산물 보존과 소비 재개를 확인하세요.",en:"8-tick task: block six ticks, release two. Conserve output and resume consumption."},
 particles:{ko:"방출 후 4틱에 파티클 만료를 확인하세요.",en:"Emit particles and observe expiry after four ticks."},
 life:{ko:"두 틱 뒤 생명 게임의 주기 복귀를 확인하세요.",en:"Observe the Life pattern returning after two ticks."},
 crowd:{ko:"진행 후 보행자의 도착을 확인하세요.",en:"Advance and observe pedestrian arrivals."},
};
/** Feed the existing renderer traversal; retain only scalar observations. */
export function observeTask(scene: Scene, start: Frame, frame: Frame) {
 const ticks = frame.tick - start.tick;
 let matched = false, all = true, produced = 0, waiting = 0, idle = 0, transport = 0;
 const consumed = (frame.rows.at(-1)?.count ?? 0) - (start.rows.at(-1)?.count ?? 0);
 return {
  row(r: Entity, index: number) {
   const before = start.rows[index];
   switch (scene) {
    case "state": matched ||= !!r.active && (r.angle ?? 0) > (before?.angle ?? 0); break;
    case "kick": matched ||= r.kind === "ball" && (r.vx ?? 0) < 0; break;
    case "boids": matched ||= r.kind === "boid" && r.energy !== before?.energy; break;
    case "traffic": matched ||= r.kind === "vehicle" && r.x > 5; break;
    case "factory":
     produced += (r.count ?? 0) - (before?.count ?? 0);
     if (r.kind === "cargo") { if (r.active) { transport += r.count ?? 0; if (r.x >= 9) waiting++; } else idle++; }
     break;
    case "particles": matched ||= (r.generation ?? 0) > (before?.generation ?? 0); all &&= !r.active; break;
    case "life": all &&= r.active === before?.active; break;
    case "crowd": matched ||= r.kind === "arrived" && before?.kind !== "arrived"; break;
   }
  },
  result() {
   const passed = scene === "factory" ? ticks === 8 && produced === 8 && consumed > 0
    : scene === "life" ? ticks > 0 && ticks % 2 === 0 && all
    : scene === "particles" ? ticks >= 4 && matched && all : matched;
   return { ticks, passed, throughput: ticks > 0 ? consumed / ticks : 0, waiting, idle,
    unprocessed: (frame.rows[0]?.count ?? 0) + transport };
  },
 };
}
export function taskResult(scene: Scene, start: Frame, frame: Frame) {
 const observation = observeTask(scene, start, frame);
 frame.rows.forEach(observation.row);
 return observation.result();
}
