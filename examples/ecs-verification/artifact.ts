// Names the Behavon build a measurement ran on.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface Artifact {
  readonly variant: string;
  readonly url: string;
  readonly sha256: string;
}

/** The production build in use: the package's own, or the experimental variant the config selected. */
export function artifact(): Artifact {
  if (process.env.NODE_ENV !== "production") throw new Error("Run with NODE_ENV=production");
  const marked = Reflect.get(globalThis, Symbol.for("behavon.verify.artifact")) as Artifact | undefined;
  const selected = process.env.ECS_VERIFY_VARIANT;
  if (selected !== undefined && selected !== "") {
    if (marked?.variant !== selected) throw new Error(`The ${selected} build was selected but not loaded`);
    return marked;
  }
  if (marked !== undefined) throw new Error(`An experimental build (${marked.variant}) is loaded without being selected`);
  const url = import.meta.resolve("behavon");
  if (!/\/dist\/prod\/index\.js$/.test(url)) throw new Error(`Expected the production build, resolved ${url}`);
  return { variant: "package", url, sha256: createHash("sha256").update(readFileSync(fileURLToPath(url))).digest("hex") };
}
