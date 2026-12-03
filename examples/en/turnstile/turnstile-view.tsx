import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { TurnstilePort } from "./turnstile";

// What each rule of the turnstile did with the input, by the rule's label.
const outcomes: Readonly<Record<string, string>> = {
  unlock: "the coin unlocked it",
  pass: "one person passed and it locked again",
  blocked: "it is locked, so nobody got through",
  "extra-coin": "it was already unlocked, so the coin was returned",
};

export function TurnstileView({ turnstile }: { readonly turnstile: TypedModelRef<TurnstilePort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(turnstile.view), Behavon.getSnapshot(turnstile.view));
  if (view === undefined) return null;
  return (
    <section>
      <output>{view.locked ? "Locked" : "Unlocked"}</output>
      <p>Passed: {view.passed}, coins returned: {view.refunds}</p>
      <button type="button" onClick={() => turnstile.coin()}>Insert coin</button>
      <button type="button" onClick={() => turnstile.push()}>Push</button>
      {view.last !== undefined && (
        <p role="status">Input {view.inputs}: {outcomes[view.last] ?? view.last}</p>
      )}
    </section>
  );
}
