import { describe, expect, it } from "vitest";
import { cFact, gAtom, gBang } from "./ast";
import { FAMILY_SIZE, compareWithOracle, familyQuery } from "./first-order-family";
import { INTERPRETER_MUTANTS, mutantRunner, type InterpreterMutant } from "./interpreter-mutants";
import { runLolliQuery, type QueryRunner } from "./lolli";
import { LOLLI_PROPERTIES, checkLolliProperty, type LolliPropertyId } from "./properties";
import { DEFAULT_PROPERTY_SEED } from "./property-generators";

// Checking the checks of the lolli-verification example: each mutant breaks one interpreter rule, and the stage C
// oracle comparison or the plan 10.2 properties (default seed, 40 cases) should notice. The table records which
// of these two checks catch which mutant, so a check that stops catching one fails here. A mutant neither catches
// would be listed with an empty row. The regression matrix and the propositional oracle comparison of
// lolli.test.ts are not run against the mutants.
const CATCHES: Readonly<Record<string, { readonly family: boolean; readonly properties: readonly LolliPropertyId[] }>> = {
  "one-ignores-leftover": { family: false, properties: ["scope"] },
  "top-always-fails": { family: false, properties: ["linear-use"] },
  "with-second-gets-nothing": { family: true, properties: ["additive-sharing"] },
  "plus-left-only": { family: true, properties: ["failure-isolation"] },
  // Caught only since the bang property was added (REVIEW-026); before, neither check caught it.
  "bang-allows-linear": { family: false, properties: ["bang"] },
  "fact-ignores-leftover": { family: true, properties: ["multiplicity", "linear-use"] },
  "linear-fact-kept": { family: true, properties: ["multiplicity", "linear-use"] },
  "lin-imp-persistent": { family: false, properties: ["scope"] },
  "int-imp-linear": { family: false, properties: ["scope"] },
  "no-occurs-check": { family: true, properties: [] },
  "eigen-escape": { family: true, properties: [] },
  "constants-all-equal": {
    family: true,
    properties: ["exchange", "linear-use", "persistent-use", "tensor-split", "additive-sharing", "scope", "failure-isolation"],
  },
};

/** Whether some query of the family disagrees with the oracle; stops at the first one. */
function familyCatches(run: QueryRunner): boolean {
  for (let index = 0; index < FAMILY_SIZE; index += 1) {
    const query = familyQuery(index);
    if (!compareWithOracle(query.goal, query.gamma, query.delta, run).agree) return true;
  }
  return false;
}

function propertiesCatching(run: QueryRunner): LolliPropertyId[] {
  return LOLLI_PROPERTIES.filter((property) => checkLolliProperty(property, DEFAULT_PROPERTY_SEED, 40, run).failure !== undefined).map(
    (property) => property.id,
  );
}

describe("Lolli Interpreter — the checks catch deliberately broken interpreters", () => {
  it("lists every mutant in the table", () => {
    expect(INTERPRETER_MUTANTS.map((mutant: InterpreterMutant) => mutant.id).sort()).toEqual(Object.keys(CATCHES).sort());
  });

  for (const mutant of INTERPRETER_MUTANTS) {
    it(`${mutant.id} (${mutant.rule}: ${mutant.fault})`, () => {
      const run = mutantRunner(mutant);
      const expected = CATCHES[mutant.id];
      expect(familyCatches(run), "oracle comparison").toBe(expected.family);
      expect(propertiesCatching(run), "properties").toEqual(expected.properties);
    }, 120_000);
  }

  it("bang-allows-linear is a real fault: !a holds with a linear a left over (regression matrix case B09)", () => {
    const bang = INTERPRETER_MUTANTS.find((mutant) => mutant.id === "bang-allows-linear");
    expect(bang).toBeDefined();
    const query = { persistent: [], linear: [cFact(gAtom("a"))], goal: gBang(gAtom("a")) };
    expect(runLolliQuery(query)).toMatchObject({ status: "exhausted", provable: false });
    expect(mutantRunner(bang!)(query)).toMatchObject({ status: "exhausted", provable: true });
  });
});
