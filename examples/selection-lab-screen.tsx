import { OriginalGallery } from "./d3-originals-screen";
export function LabScreen({ lang }: { lang: "ko" | "en" }) {
  return <section>
    <OriginalGallery ko={lang === "ko"} />
    <a href="#selection-observatory">{lang === "ko" ? "선택 지점 관측소 열기" : "Open selected site observatory"}</a>
  </section>;
}
