// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { GreetingTarget, MetaSupervisor } from "./basic-machine-meta";
import { BasicMachineMetaView } from "./basic-machine-meta-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicMachineMetaView", () => {
  it("replaces rules, sequences reset + step, and shows reflection roundtrip on screen", async () => {
    const target = Behavon.createModel(GreetingTarget, undefined);
    const supervisor = Behavon.createModel(MetaSupervisor, target);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicMachineMetaView supervisor={supervisor} />));

    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(container.querySelector("[data-target-term]")?.textContent).toBe('"draft"');
    await click("승인 실행 (metaApply)");
    expect(container.querySelector("[data-target-term]")?.textContent).toBe('"ready"');

    await click("VIP 승인 규칙 교체 (metaReplaceRule)");
    await click("초안 복귀 후 1단계 (metaSeq)");
    expect(container.querySelector("[data-target-term]")?.textContent).toBe('"vip-ready"');

    await click("보관 규칙 추가 (metaAddRule)");
    expect(container.querySelector("[data-target-rules]")?.textContent).toBe("approve, archive");

    await click("기본 규칙·초안 복원 (controller)");
    expect(container.querySelector("[data-target-term]")?.textContent).toBe('"draft"');
    expect(container.querySelector("[data-reflection]")?.textContent).toContain('greeting("vip-ready")');

    await act(async () => root.unmount());
    supervisor.dispose();
    target.dispose();
  });
});
