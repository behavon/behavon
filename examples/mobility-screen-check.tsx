import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, vi } from "vitest";
import { MobilityScreen } from "./mobility-analytics-screen";
import type { Request, Response } from "./mobility-analytics";
import { WORDS } from "./mobility-types";

export async function checkScreen(lang: "ko" | "en", benchmark: boolean) {
  const container = document.createElement("div");
  const root = createRoot(container);
  const requests: Request[] = [];
  const terminate = vi.fn();
  let emit!: (response: Response) => void;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("Worker", class {
    onmessage!: (event: {data: Response}) => void;
    constructor() { emit = data => this.onmessage({data}); }
    postMessage(request: Request) { requests.push(request); }
    terminate = terminate;
  });
  const click = async (text: string) => {
    const button = Array.from(container.querySelectorAll("button")).find(item => item.textContent?.includes(text));
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  const complete = (id: number, count: number) => {
    const stats = new Array<number>(WORDS).fill(0);
    stats[0] = stats[6] = stats[22] = stats[190] = stats[446] = stats[456] = count;
    emit({id,type:"result",size:100000,prepareMs:1,
      result:{stats,backend:"js",reason:"auto → JS",elapsed:2,initMs:0,blocks:2}});
  };
  try {
    await act(async () => root.render(<MobilityScreen lang={lang} benchmark={benchmark}/>));
    expect(requests).toHaveLength(0);
    await click(lang === "ko" ? "데이터 준비" : "Prepare data");
    expect(requests[0]).toMatchObject({size:100000,op:"prepare"});
    await act(async () => complete(requests[0].id,100000));
    if (benchmark) {
      await click(lang === "ko" ? "비교 실행" : "Compare engines");
      expect(requests[1].op).toBe("compare");
      await act(async () => emit({type:"report",id:requests[1].id,report:[
        {backend:"webgpu",status:"error",samples:[],initMs:0,error:"unsupported"},
      ]}));
      expect(container.querySelector("[data-comparison]")?.textContent).toContain("unsupported");
    } else {
      await click("07–10");
      expect(requests[1].query).toMatchObject({from:7,to:10});
      await click(lang === "ko" ? "필터 초기화" : "Reset filters");
      expect(requests[2].query).toMatchObject({from:0,to:24});
      await act(async () => { complete(requests[2].id,100000); complete(requests[1].id,42); });
      expect(container.querySelector(".trip-kpis strong")?.textContent).toBe("100,000");
    }
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
  expect(terminate).toHaveBeenCalledOnce();
}
