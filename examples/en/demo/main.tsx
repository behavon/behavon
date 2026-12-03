import { demoCases } from "./cases";
import { createDemoHost } from "./demo-host";

const picker = document.querySelector<HTMLSelectElement>("#case")!;
const restart = document.querySelector<HTMLButtonElement>("#restart")!;
const host = createDemoHost(document.querySelector("#app")!, demoCases);

for (const item of demoCases) picker.append(new Option(item.label, item.id));

const showHash = () => {
  picker.value = host.show(location.hash.slice(1)).id;
};
picker.addEventListener("change", () => {
  location.hash = picker.value;
});
// Picking the case that is already shown changes nothing, so starting it again has its own button.
restart.addEventListener("click", () => {
  host.show(picker.value);
});
window.addEventListener("hashchange", showHash);
window.addEventListener("pagehide", () => host.dispose(), { once: true });
showHash();
