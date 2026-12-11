import Behavon, { transaction as tx, type TransactionAccess } from "behavon";
const s = Behavon.createId({ value: Behavon.StateType<number>() }).value;
Behavon.transaction.atomic([s], ({ get }) => get(s) >= 0);
Behavon.transaction.atomic([s], ({ set }) => { set(s, 1); return true });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], ({ set }) => { set(s, 1) });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], ({ set }) => { if (flag) return true; set(s, 1) });
Behavon.transaction.atomic([s], () => { if (flag) return true; else return false });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], () => { if (flag) return; return true });
Behavon.transaction.atomic([s], () => { if (flag) return true; throw new Error('x') });
Behavon.transaction.atomic([s], () => { switch (k) { case 1: return true; default: return false } });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], () => { switch (k) { case 1: return true } });
Behavon.transaction.atomic([s], () => { try { return work() } catch { return false } });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], () => { try { return work() } catch { log() } });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], () => { for (const x of xs) { if (x) return true } });
Behavon.transaction.atomic([s], () => { while (true) { if (flag) return true } });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], () => { return undefined });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], function () { work() });
// @ts-expect-error atomic requires a synchronous boolean result.
tx.atomic([s], () => { work() });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], () => { xs.forEach((x) => { return true }) });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], () => { Behavon.transaction.atomic([s], () => true) });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], (() => { work() }) as Body);
Behavon.transaction.atomic([s], ({ set }: TransactionAccess): boolean => { set(s, 1); return true });
// @ts-expect-error atomic requires a synchronous boolean result.
const body = () => { work() }; Behavon.transaction.atomic([s], body);
other.atomic([s], () => { work() });
// @ts-expect-error atomic requires a synchronous boolean result.
Behavon.transaction.atomic([s], async () => { await work() });
Behavon.transaction.atomic([s], () => { try { return true } finally { log() } });
Behavon.transaction.atomic([], () => { let ok = true; from.withdraw(1, (r) => { ok = r }); return ok });
// @ts-expect-error atomic requires a synchronous boolean result.
tx.atomic([s], () => void work());
// @ts-expect-error atomic requires a synchronous boolean result.
tx.atomic([s], () => undefined);

function unrelated(transaction: Other) {
  transaction.atomic([s], () => {});
}

export function AtomicDuringEvaluationModel() {
  const [value] = Behavon.useState(0);
  tx.atomic([s], () => true);
  return value;
}

declare const flag: boolean;
declare const k: number;
declare const xs: boolean[];
declare function work(): boolean;
declare function log(): void;
declare const from: { withdraw(value: number, callback: (result: boolean) => void): void };
type Body = () => void;
type Other = { atomic(states: unknown[], body: Body): void };
declare const other: Other;
