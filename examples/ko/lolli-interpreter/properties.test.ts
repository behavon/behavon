import { describe, expect, it } from "vitest";
import { LOLLI_PROPERTIES, checkLolliProperty } from "./properties";
import { DEFAULT_PROPERTY_SEED } from "./property-generators";

// Plan section 10.2: the properties of ./properties.ts on generated queries. LOLLI_PROPERTY_SEED=<seed> runs
// another seed; a failure names the seed and the case, so the same command reproduces it.
const CASES = 40;

const RUN_SEED = (() => {
  const raw = process.env.LOLLI_PROPERTY_SEED;
  const parsed = raw === undefined ? Number.NaN : Number.parseInt(raw, 10);
  const maxOffset = Math.max(...LOLLI_PROPERTIES.map((property) => property.offset));
  return Number.isSafeInteger(parsed) && Number.isSafeInteger(parsed + maxOffset) ? parsed : DEFAULT_PROPERTY_SEED;
})();

describe("Lolli Interpreter — properties of linear logic on generated queries (plan 10.2)", () => {
  for (const property of LOLLI_PROPERTIES) {
    it(property.name, () => {
      const result = checkLolliProperty(property, RUN_SEED, CASES);
      const where = `LOLLI_PROPERTY_SEED=${RUN_SEED}, property seed ${result.seed}`;
      expect(result.failure, `${property.id} (${where})`).toBeUndefined();
      expect(result.cases).toBe(CASES);
    });
  }
}, 120_000);
