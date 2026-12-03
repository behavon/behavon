import { useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { KitchenPort } from "./kitchen";

const names: Readonly<Record<string, string>> = {
  flour: "밀가루",
  egg: "달걀",
  milk: "우유",
  butter: "버터",
  oven: "오븐",
  pan: "팬",
  dough: "반죽",
  batter: "팬케이크 반죽",
  bread: "빵",
  pancake: "팬케이크",
};

const nameOf = (item: string) => names[item] ?? item;

/** The recipes as the screen describes them. A test checks them against the rules of the Kitchen. */
export const recipes: readonly {
  readonly name: string;
  /** Ingredients that are used up. */
  readonly uses: readonly string[];
  /** Tools that are needed and are still there afterwards. */
  readonly tools: readonly string[];
  readonly makes: string;
}[] = [
  { name: "dough", uses: ["flour", "egg"], tools: [], makes: "dough" },
  { name: "batter", uses: ["flour", "egg", "milk"], tools: [], makes: "batter" },
  { name: "bread", uses: ["dough"], tools: ["oven"], makes: "bread" },
  { name: "pancake", uses: ["batter", "butter"], tools: ["pan"], makes: "pancake" },
];

export function KitchenView({ kitchen }: { readonly kitchen: TypedModelRef<KitchenPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(kitchen.view), Behavon.getSnapshot(kitchen.view));
  // Which recipe was asked for last. The Model only says whether the last one could be cooked.
  const [asked, setAsked] = useState<string | undefined>(undefined);
  if (view === undefined) return null;
  const result = view.cooked === undefined || asked === undefined
    ? ""
    : `${nameOf(asked)}: ${view.cooked ? "만들었습니다" : "재료가 모자랍니다"}`;
  return (
    <section>
      <output>{result}</output>
      <h3>조리법</h3>
      <ul data-recipes>
        {recipes.map((recipe) => (
          <li key={recipe.name}>
            <button type="button" onClick={() => { setAsked(recipe.makes); kitchen.cook(recipe.name); }}>{nameOf(recipe.makes)}</button>
            {" "}
            <span>
              {recipe.uses.map(nameOf).join(" + ")} → {nameOf(recipe.makes)}
              {recipe.tools.length > 0 && ` (도구: ${recipe.tools.map(nameOf).join(", ")})`}
            </span>
          </li>
        ))}
      </ul>
      <h3>부엌에 있는 것</h3>
      <ul data-pantry>
        {Object.entries(view.pantry).map(([name, count]) => <li key={name}>{`${nameOf(name)} x${count}`}</li>)}
      </ul>
    </section>
  );
}
