import Behavon, { type Model, type Signal, type TypedModelRef } from "behavon";

interface Events {
  coupon: Signal<readonly [number]>;
  failure: Signal;
  pay: Signal<readonly [number]>;
  lock: Signal<readonly [boolean]>;
}
const events = Behavon.createPort<Events>({
  coupon: Behavon.SignalType(), failure: Behavon.SignalType(), pay: Behavon.SignalType(), lock: Behavon.SignalType(),
});
export const EventsModel: Model<undefined, undefined, Events> = () => {
  const send = Behavon.useCallback(() => {}, []);
  Behavon.useSignal(events, "coupon", send);
  Behavon.useSignal(events, "failure", send);
  Behavon.useSignal(events, "pay", send);
  Behavon.useSignal(events, "lock", send);
  Behavon.useExport(events, "coupon");
  Behavon.useExport(events, "failure");
  Behavon.useExport(events, "pay");
  Behavon.useExport(events, "lock");
  return undefined;
};

const checkout = Behavon.createRules({
  signals: { coupon: true, failure: true },
  rules: {
    blocked: {
      facts: { failures: Behavon.Fact.take("failure", { count: 3, within: 10000 }) },
      verdict: () => true,
    },
    discount: {
      facts: { coupons: Behavon.Fact.take("coupon", { count: 1, max: 1, within: 60000 }) },
      when: (_, amount: number) => amount >= 50000,
      verdict: ({ facts }) => facts.coupons[0].payload as number,
    },
  },
  decisions: {
    pay: {
      rules: ["blocked", "discount"],
      resolve(matches, amount: number) {
        if (matches.blocked) return { result: "blocked" as const, consume: ["blocked"] };
        if (matches.discount !== undefined) return { result: amount - matches.discount, consume: ["discount"] };
        return { result: amount, consume: [] };
      },
    },
  },
});
type Input = { events: TypedModelRef<Events> };
export function Order(input: Input & { clock: { now(): number }; report: (result: number | "blocked") => void }) {
  const source = Behavon.usePort(input.events);
  const rules = Behavon.useRules(checkout, { signals: { coupon: source.coupon, failure: source.failure } }, { clock: input.clock });
  const pay = Behavon.useCallback((amount: number) => {
    input.report(rules.decide("pay", amount));
  }, [input, rules]);
  Behavon.useListen(source.pay, pay);
  return undefined;
}

const editing = Behavon.createRules({
  signals: { lock: true },
  rules: {
    locked: {
      facts: { flag: Behavon.Fact.fold({
        initial: params => params.locked,
        on: { lock: (_, next: boolean) => next },
      }) },
      when: ({ facts }) => facts.flag,
      verdict: () => true,
    },
  },
});
interface EditorPort { edit: Signal<readonly [string]>; save: Signal }
const editor = Behavon.createPort<EditorPort>({ edit: Behavon.SignalType(), save: Behavon.SignalType() });
export const Editor: Model<Input & {
  locked: boolean; trace: (action: string) => void; store: (text: string) => void;
}, undefined, EditorPort> = input => {
  const source = Behavon.usePort(input.events);
  const rules = Behavon.useRules(editing, { signals: { lock: source.lock }, params: { locked: input.locked } });
  const text = Behavon.useMutable("");
  const edit = Behavon.useCallback((next: string) => {
    if (rules.ask("locked").matched) return;
    text.set(next);
    input.trace("edit");
  }, [input, rules, text]);
  const save = Behavon.useCallback(() => {
    if (rules.ask("locked").matched) return;
    input.store(text.get());
    input.trace("save");
  }, [input, rules, text]);
  Behavon.useSignal(editor, "edit", edit);
  Behavon.useSignal(editor, "save", save);
  Behavon.useExport(editor, "edit");
  Behavon.useExport(editor, "save");
  return undefined;
};
