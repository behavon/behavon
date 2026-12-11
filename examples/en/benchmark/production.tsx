/// <reference types="vite/client" />
import { createRoot } from "react-dom/client";
import Behavon from "behavon";
import { BenchmarkController } from "./runner";
import { BenchmarkView } from "./benchmark-view";

if (!import.meta.env.PROD) throw new Error("Production build required");
const controller = Behavon.createModel(BenchmarkController, undefined);
const root = createRoot(document.querySelector("main")!);
root.render(<BenchmarkView controller={controller} />);
window.addEventListener("pagehide", event => {
  if (!event.persisted) {
    root.unmount();
    controller.dispose();
  }
});
