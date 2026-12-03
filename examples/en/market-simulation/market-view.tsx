import { useSyncExternalStore } from "react";
import Behavon, { type SnapshotId, type TypedModelRef } from "behavon";
import type { ClockScreenPort } from "./clock";
import type { ExchangeView } from "./exchange";
import type { PortfolioView } from "./portfolio";

function useView<Value>(id: SnapshotId<Value>): Value | undefined {
  return useSyncExternalStore(Behavon.subscribe(id), Behavon.getSnapshot(id));
}

function PortfolioRow({ id }: { readonly id: SnapshotId<PortfolioView> }) {
  const view = useView(id);
  if (view === undefined) return null;
  const holdings = Object.entries(view.holdings).filter(([, count]) => count > 0).map(([stockId, count]) => `${stockId} ${count}`);
  return (
    <tr>
      <td>{view.name}</td>
      <td>{view.cash}</td>
      <td>{holdings.join(", ") || "-"}</td>
    </tr>
  );
}

type Portfolios = readonly SnapshotId<PortfolioView>[];

function NameIfOwner({ id, traderId }: { readonly id: SnapshotId<PortfolioView>; readonly traderId: string }) {
  const view = useView(id);
  return view?.traderId === traderId ? <>{view.name}</> : null;
}

/** The name of a trader. A trade holds the trader's id only; the name is in that trader's portfolio. */
function TraderName({ traderId, portfolios }: { readonly traderId: string; readonly portfolios: Portfolios }) {
  // The list of portfolios never changes, so the position is a stable key.
  return <>{portfolios.map((id, index) => <NameIfOwner key={index} id={id} traderId={traderId} />)}</>;
}

export interface MarketViewProps {
  readonly clock: TypedModelRef<ClockScreenPort>;
  readonly views: {
    readonly exchange: SnapshotId<ExchangeView>;
    readonly portfolios: Portfolios;
  };
}

export function MarketView({ clock, views }: MarketViewProps) {
  const step = useView(clock.step);
  const exchange = useView(views.exchange);
  if (step === undefined || exchange === undefined) return null;
  const prices = Object.entries(exchange.prices);
  const latest = exchange.trades.filter((trade) => trade.step === step);
  const refused = exchange.refusals.filter((refusal) => refusal.step === step);
  const none = <p>None</p>;
  return (
    <main>
      <p role="status">Step {step}</p>
      <button type="button" onClick={() => clock.advance()}>Next step</button>
      <h3>Prices</h3>
      {prices.length === 0 && none}
      <ul aria-label="Prices">
        {prices.map(([stockId, price]) => <li key={stockId}>{stockId} {price}</li>)}
      </ul>
      <h3>Traders</h3>
      <table aria-label="Traders">
        <thead><tr><th>Name</th><th>Cash</th><th>Holdings</th></tr></thead>
        {/* The list of portfolios never changes, so the position is a stable key. */}
        <tbody>{views.portfolios.map((id, index) => <PortfolioRow key={index} id={id} />)}</tbody>
      </table>
      <h3>Trades this step</h3>
      {latest.length === 0 && none}
      <ol aria-label="Trades this step">
        {latest.map((trade, index) => (
          <li key={index}>
            <TraderName traderId={trade.traderId} portfolios={views.portfolios} /> {trade.side === "buy" ? "buys" : "sells"} {trade.stockId} {trade.quantity} shares @ {trade.price}
          </li>
        ))}
      </ol>
      <h3>Refusals this step</h3>
      {refused.length === 0 && none}
      <ol aria-label="Refusals this step">
        {refused.map((refusal, index) => (
          <li key={index}><TraderName traderId={refusal.traderId} portfolios={views.portfolios} /> {refusal.stockId}: {refusal.reason}</li>
        ))}
      </ol>
    </main>
  );
}
