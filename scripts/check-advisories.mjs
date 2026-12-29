import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const targets = ['.', 'examples', 'packages/devtools-mcp', 'packages/devtools-ui', 'packages/devtools-app', 'packages/devtools-app/src-tauri'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function findings(report, cargo) {
  if (!object(report) || report.error) throw new Error('Invalid audit report or service error');
  if (cargo) {
    const v = report.vulnerabilities;
    if (!object(v) || !Array.isArray(v.list) || v.count !== v.list.length || v.found !== (v.count > 0) || !object(report.warnings)) throw new Error('Invalid Cargo report');
    return v.list.map(item => {
      if (typeof item.advisory?.id !== 'string' || !item.advisory.id) throw new Error('Missing RustSec ID');
      return { ids: [item.advisory.id], label: item.advisory.id, blocked: true };
    });
  }
  if (report.auditReportVersion !== 2 || !object(report.vulnerabilities) || !Number.isInteger(report.metadata?.vulnerabilities?.total) || report.metadata.vulnerabilities.total < 0 || report.metadata.vulnerabilities.total !== Object.keys(report.vulnerabilities).length) throw new Error('Invalid npm report');
  return Object.entries(report.vulnerabilities).flatMap(([name, item]) => {
    if (!['info', 'low', 'moderate', 'high', 'critical'].includes(item.severity) || !Array.isArray(item.via)) throw new Error('Invalid npm vulnerability');
    // Keep independent advisories separate: one exception cannot waive siblings.
    return (item.via.length ? item.via : [null]).map(v => {
      const ids = object(v) ? [String(v.source ?? ''), typeof v.url === 'string' ? v.url.split('/').pop() : ''].filter(Boolean) : [];
      return { ids, label: `${name} (${item.severity}) ${ids.join(',')}`, blocked: ['high', 'critical'].includes(item.severity) };
    });
  });
}

export function runChecks({ execute = spawnSync, exceptions = [], now = new Date() } = {}) {
  const results = [];
  try {
    if (!Array.isArray(exceptions)) throw new Error('Exceptions must be an array');
    for (const entry of exceptions) {
      if (!object(entry) || !['id', 'target', 'reason', 'owner', 'expires'].every(key => typeof entry[key] === 'string' && entry[key].trim()) || !targets.includes(entry.target) || !/^\d{4}-\d{2}-\d{2}$/.test(entry.expires)) throw new Error('Invalid exception fields');
      const expiry = new Date(`${entry.expires}T00:00:00Z`);
      if (!Number.isFinite(+expiry) || expiry.toISOString().slice(0, 10) !== entry.expires || expiry <= now) throw new Error(`Expired or invalid exception: ${entry.id}`);
    }
  } catch (error) {
    return { code: 2, results: [{ target: 'policy', kind: 'error', message: error.message }] };
  }
  for (const target of targets) {
    try {
      const cargo = target.endsWith('src-tauri');
      const command = cargo ? 'cargo' : 'npm';
      const args = cargo ? ['audit', '--json', '--file', 'Cargo.lock'] : ['audit', '--json', '--audit-level=high', '--package-lock-only', '--include=dev', '--include=optional', '--include=peer', '--registry=https://registry.npmjs.org'];
      const response = execute(command, args, { cwd: target, encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024, shell: process.platform === 'win32' && !cargo });
      if (response.error || ![0, 1].includes(response.status)) throw new Error(response.error?.message ?? `Tool exit ${response.status}`);
      if (!response.stdout?.trim()) {
        const cvss = cargo && response.stderr?.match(/unsupported CVSS version: [0-9]+\.[0-9]+/i);
        throw new Error(cvss ? 'RustSec database: ' + cvss[0] : command + ' audit returned no JSON');
      }
      const report = JSON.parse(response.stdout);
      const entries = findings(report, cargo);
      if (response.status === 1 && !entries.some(entry => entry.blocked)) throw new Error('Unexpected nonzero audit exit');
      const blocked = entries.filter(entry => entry.blocked && !exceptions.some(exception => exception.target === target && entry.ids.includes(exception.id)));
      results.push({ target, kind: blocked.length ? 'blocked' : 'pass', message: `${entries.length} findings; ${blocked.length} blocked`, findings: entries });
    } catch (error) {
      results.push({ target, kind: 'error', message: error.message });
    }
  }
  return { code: results.some(r => r.kind === 'error') ? 2 : results.some(r => r.kind === 'blocked') ? 1 : 0, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const policy = JSON.parse(readFileSync(new URL('../.github/advisory-exceptions.json', import.meta.url), 'utf8'));
    const result = runChecks({ exceptions: policy });
    for (const item of result.results) console.log(JSON.stringify(item));
    process.exitCode = result.code;
  } catch (error) {
    console.error(`Advisory policy error: ${error.message}`);
    process.exitCode = 2;
  }
}
