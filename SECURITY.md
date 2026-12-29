# Dependency advisory policy

The independent [Dependency advisories workflow](.github/workflows/advisories.yml)
checks pushes to main, pull requests, weekly, and on manual dispatch. It audits
runtime, development, optional and peer dependencies from these existing locks:

- `package-lock.json`
- `examples/package-lock.json`
- `packages/devtools-mcp/package-lock.json`
- `packages/devtools-ui/package-lock.json`
- `packages/devtools-app/package-lock.json`
- `packages/devtools-app/src-tauri/Cargo.lock`

Run `node --test scripts/check-advisories.test.mjs` for offline policy tests.
Run `node scripts/check-advisories.mjs` from the repository root for live checks
with Node 24/npm 11 and cargo-audit 0.21.2 installed. No npm installation, build,
lockfile rewrite, automatic fix or dependency update is performed by the checker.

## Blocking and evidence

npm high/critical findings block. Lower severities remain visible in the log.
Cargo vulnerability advisories all block, including ones without a CVSS score:
this deliberately conservative Rust policy avoids silently treating missing
severity as low. Cargo informational warnings alone do not block.
Each root produces a JSON log line with pass, blocked or error and finding IDs.
The checker continues through all roots after individual failures. Exit 0 means
policy pass (possibly with exceptions), 1 means blocked advisories, and 2 means
an execution, network, report-format or policy error. An error takes precedence
if both errors and blocked advisories occur; the per-root log retains both.
Empty, malformed and unrecognized reports fail closed. Workflow setup failures
also fail the job before live auditing. CI logs are the retained evidence;
there are no additional report copies or caches.

## Advisory sources and network

Each live npm check queries `https://registry.npmjs.org` using the locked tree,
explicitly including development, optional and peer dependencies. npm sends
dependency metadata to the registry. cargo-audit fetches the RustSec advisory
database using its normal online update, with no offline/no-fetch bypass.
The workflow also requires GitHub and crates.io access to install its pinned
tool. Network or service failures are failures, not clean vulnerability results.
No credentials or private registry tokens are supplied. The policy covers the
public lockfiles above, not undisclosed private dependencies or exploitability.
Tool updates require reviewed changes; advisory data refreshes on each run.
See [npm audit documentation](https://docs.npmjs.com/cli/v11/commands/npm-audit/)
and [cargo-audit](https://github.com/rustsec/rustsec/tree/main/cargo-audit).

## Time limited exceptions

The tracked `.github/advisory-exceptions.json` starts as an empty array.
A reviewed exception must contain all of:

```json
{
  "id": "GHSA-example-or-RUSTSEC-ID",
  "target": "packages/devtools-app",
  "reason": "Evidence, mitigation and remediation issue/link",
  "owner": "Responsible maintainer",
  "expires": "2027-01-15"
}
```

Use an exact advisory ID (npm GHSA or numeric source ID; Cargo RUSTSEC ID) and
one exact target from the six roots above (`.` for the root npm project).
Wildcards and package-wide exemptions are unsupported. Expiry is exclusive at
00:00 UTC on that date. Missing fields, invalid dates and expired exceptions
fail even if no current finding matches. An exception only waives its matching
finding in its target; it never suppresses tool errors. Transitive npm findings
without an explicit advisory ID remain blocked and require remediation.
Remove exceptions when fixed; renewal requires renewed evidence and review.

A passing check is not a guarantee of vulnerability absence. Live service
availability, current findings and hosted GitHub execution must be verified in
the actual workflow; offline fixture tests cannot establish them.
