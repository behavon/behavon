import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

/**
 * Locates an optional sibling `behavon-query` build linked to this repository.
 * Returns `undefined` when absent or linked elsewhere so cross-library tests can skip cleanly
 * on clean CI runners (see internal/TESTING.md).
 */
export function findBehavonQueryEntry(repoRoot: string): string | undefined {
  const queryDir = path.resolve(process.env.BEHAVON_QUERY_DIR ?? path.join(repoRoot, "../behavon-query"));
  const entry = path.join(queryDir, "dist/index.js");
  if (!existsSync(entry)) return undefined;
  const linked = path.join(queryDir, "node_modules/behavon");
  const linkedRoot = existsSync(linked) ? realpathSync(linked) : undefined;
  if (linkedRoot !== realpathSync(repoRoot)) return undefined;
  return entry;
}

/**
 * The behavon-query build the cross-library tests load, checked before use. See internal/TESTING.md.
 * `BEHAVON_QUERY_DIR` points at a behavon-query checkout; by default it is the repository's sibling folder.
 */
export function resolveBehavonQueryEntry(repoRoot: string): string {
  const queryDir = path.resolve(process.env.BEHAVON_QUERY_DIR ?? path.join(repoRoot, "../behavon-query"));
  const entry = path.join(queryDir, "dist/index.js");
  if (!existsSync(entry)) {
    throw new Error(
      `behavon-query build not found at ${entry}. Build behavon-query there, or set BEHAVON_QUERY_DIR (internal/TESTING.md).`,
    );
  }
  const linked = path.join(queryDir, "node_modules/behavon");
  const linkedRoot = existsSync(linked) ? realpathSync(linked) : undefined;
  if (linkedRoot !== realpathSync(repoRoot)) {
    throw new Error(
      `behavon-query at ${queryDir} resolves behavon to ${linkedRoot ?? "nothing"}, not ${repoRoot}; ` +
        "it would observe a different runtime. Install it with behavon linked to this repository (internal/TESTING.md).",
    );
  }
  return entry;
}
