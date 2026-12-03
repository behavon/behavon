import type { DemoGuide } from "./cases";

/** The guide of one case: what it is, what to try, and why it behaves that way. */
export function DemoGuideView({ guide }: { readonly guide: DemoGuide }) {
  return (
    <aside data-guide>
      <p>{guide.summary}</p>
      <h2>해 볼 것</h2>
      <ol>{guide.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
      <details>
        <summary>왜 그렇게 되는가</summary>
        {guide.why.map((item, index) => (
          <div key={index}>
            <pre><code>{item.code}</code></pre>
            <p>{item.text}</p>
          </div>
        ))}
      </details>
    </aside>
  );
}
