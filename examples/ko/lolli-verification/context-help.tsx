import { CONTEXT_TEXT, contextRows, exampleGoalText, type ContextExample, type Lang } from "./context-explanation";

/** The context explanation on screen; every text comes from context-explanation.ts, as in the README. */
export function ContextHelp({ lang, examples }: { readonly lang: Lang; readonly examples: readonly ContextExample[] }) {
  const t = CONTEXT_TEXT[lang];
  const h = t.headings;
  return (
    <details data-context-help>
      <summary>{t.title}</summary>
      <p>
        {t.question} {t.labels}
      </p>
      <ul>
        {t.definitions.map((definition) => (
          <li key={definition.term}>
            {definition.term}: {definition.text}
          </li>
        ))}
      </ul>
      <table>
        <thead>
          <tr>
            <th>{h.context}</th>
            <th>{h.contents}</th>
            <th>{h.words}</th>
          </tr>
        </thead>
        <tbody>
          {contextRows().map((row) => (
            <tr key={row.key} data-context={row.key}>
              <td>{row.label}</td>
              <td>
                <code>{row.contents.length === 0 ? t.empty : row.contents.join(", ")}</code>
              </td>
              <td>{row.note[lang]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p data-context-examples-lead>
        {t.examplesLead(exampleGoalText())} {examples.every((example) => example.agree) ? t.agree : t.disagree}
      </p>
      <table data-context-examples>
        <thead>
          <tr>
            <th>{h.query}</th>
            <th>{h.answers}</th>
            <th>{h.why}</th>
          </tr>
        </thead>
        <tbody>
          {examples.map((example) => (
            <tr key={example.label}>
              <td>{example.label}</td>
              <td>{example.answers.length === 0 ? t.none : example.answers.join(", ")}</td>
              <td>{example.why[lang]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{t.closing}</p>
    </details>
  );
}
