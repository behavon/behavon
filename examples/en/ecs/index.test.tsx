// @vitest-environment jsdom
import { checkPlayground } from "../../ecs/playground-checks";
import { EcsExample } from "./index";

checkPlayground(<EcsExample />, {
  title: "ECS playground", toggle: "Toggle region", save: "Save checkpoint", restore: "Restore checkpoint",
  step: "Step", spawn: "Spawn", scene: "Scene", strategy: "Update strategy", play: "Play", pause: "Pause", reset: "Reset",
});
