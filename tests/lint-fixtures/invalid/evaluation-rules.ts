import Behavon from "behavon";

const policy = Behavon.createRules({ signals: {}, rules: { blocked: { facts: {}, verdict: () => true } }, decisions: { pay: { rules: ["blocked"], resolve: () => ({ result: 0, consume: [] }) } } });
export function Guard() {
  const rules = Behavon.useRules(policy, { signals: {} });
  rules.ask("blocked");
  rules.decide("pay");
  return undefined;
}

export function makePolicy() {
  return Behavon.createRules({ signals: {}, rules: {} });
}
