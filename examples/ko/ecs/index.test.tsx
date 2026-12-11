// @vitest-environment jsdom
import { checkPlayground } from "../../ecs/playground-checks";
import { EcsExample } from "./index";

checkPlayground(<EcsExample />, {
  title: "ECS 실험실", toggle: "영역 전환", save: "체크포인트 저장", restore: "체크포인트 복원",
  step: "한 틱 실행", spawn: "생성", scene: "시뮬레이션", strategy: "갱신 전략", play: "재생", pause: "일시 정지", reset: "초기화",
});
