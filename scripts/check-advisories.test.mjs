import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runChecks } from './check-advisories.mjs';

const roots = ['.', 'examples', 'packages/devtools-mcp', 'packages/devtools-ui', 'packages/devtools-app', 'packages/devtools-app/src-tauri'];
const cleanNpm = { auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: { total: 0 } } };
const cleanCargo = { vulnerabilities: { found: false, count: 0, list: [] }, warnings: {} };
const npmFinding = { ...cleanNpm, vulnerabilities: { demo: { severity: 'high', via: [{ source: 123, severity: 'high', url: 'https://github.com/advisories/GHSA-test' }] } }, metadata: { vulnerabilities: { total: 1 } } };
const cargoFinding = { vulnerabilities: { found: true, count: 1, list: [{ advisory: { id: 'RUSTSEC-2026-0001', title: 'fixture' }, package: { name: 'demo', version: '1.0.0' } }] }, warnings: {} };
function run(overrides = {}, exceptions = []) {
  const calls = [];
  const result = runChecks({ exceptions, now: new Date('2026-12-29T00:00:00Z'), execute(command, args, options) {
    calls.push({ command, args, cwd: options.cwd });
    return overrides[options.cwd] ?? { status: 0, stdout: JSON.stringify(options.cwd.endsWith('src-tauri') ? cleanCargo : cleanNpm) };
  } });
  return { ...result, calls };
}
test('audits every lockfile without installs and includes development dependencies', () => {
  const result = run();
  assert.equal(result.code, 0);
  assert.deepEqual(result.calls.map(c => c.cwd), roots);
  assert.ok(result.calls.slice(0, 5).every(c => c.args.includes('--package-lock-only') && c.args.includes('--include=dev')));
  assert.deepEqual(result.calls[5].args, ['audit', '--json', '--file', 'Cargo.lock']);
});
test('blocks npm high and Cargo vulnerabilities while continuing other targets', () => {
  const result = run({ '.': { status: 1, stdout: JSON.stringify(npmFinding) }, 'packages/devtools-app/src-tauri': { status: 1, stdout: JSON.stringify(cargoFinding) } });
  assert.equal(result.code, 1);
  assert.equal(result.results.filter(r => r.kind === 'blocked').length, 2);
  assert.equal(result.calls.length, 6);
});
test('low npm findings are reported without blocking', () => {
  const report = { ...npmFinding, vulnerabilities: { demo: { severity: 'low', via: [] } } };
  assert.equal(run({ '.': { status: 0, stdout: JSON.stringify(report) } }).code, 0);
});
for (const [name, response] of Object.entries({ empty: { status: 0, stdout: '' }, malformed: { status: 0, stdout: '{' }, schema: { status: 0, stdout: '{}' }, network: { status: 1, stdout: '{"error":{"code":"ENETUNREACH"}}' }, process: { status: null, error: new Error('missing tool') }, unexpectedExit: { status: 2, stdout: JSON.stringify(cleanNpm) } })) {
  test(`fails closed on ${name} tool result`, () => {
    const result = run({ '.': response });
    assert.equal(result.code, 2);
    assert.equal(result.results[0].kind, 'error');
  });
}
const exception = { id: 'GHSA-test', target: '.', reason: 'Temporary mitigation', owner: 'security team', expires: '2026-12-30' };
test('only a matching unexpired scoped exception permits a finding', () => {
  const response = { status: 1, stdout: JSON.stringify(npmFinding) };
  assert.equal(run({ '.': response }, [exception]).code, 0);
  assert.equal(run({ examples: response }, [exception]).code, 1);
});
for (const patch of [{ expires: '2026-12-29' }, { expires: '2026-02-30' }, { reason: '' }, { owner: '' }, { target: '*' }, { id: '' }]) {
  test(`rejects invalid exception ${JSON.stringify(patch)}`, () => assert.equal(run({}, [{ ...exception, ...patch }]).code, 2));
}

test('critical npm findings cannot be waived by an unrelated advisory ID', () => {
  const report = { ...npmFinding, vulnerabilities: { demo: { ...npmFinding.vulnerabilities.demo, severity: 'critical' } } };
  assert.equal(run({ '.': { status: 1, stdout: JSON.stringify(report) } }, [{ ...exception, id: 'GHSA-other' }]).code, 1);
});
test('Cargo findings accept only matching RustSec exceptions', () => {
  const response = { status: 1, stdout: JSON.stringify(cargoFinding) };
  assert.equal(run({ 'packages/devtools-app/src-tauri': response }, [{ ...exception, id: 'RUSTSEC-2026-0001', target: 'packages/devtools-app/src-tauri' }]).code, 0);
});
test('malformed Cargo reports and inconsistent counts fail closed', () => {
  for (const report of [{}, { vulnerabilities: { found: false, count: 1, list: [] }, warnings: {} }]) {
    assert.equal(run({ 'packages/devtools-app/src-tauri': { status: 0, stdout: JSON.stringify(report) } }).code, 2);
  }
});
test('tool errors take precedence without losing blocked root results', () => {
  const result = run({ '.': { status: 1, stdout: JSON.stringify(npmFinding) }, examples: { status: null, error: new Error('timeout') } });
  assert.equal(result.code, 2);
  assert.equal(result.results[0].kind, 'blocked');
  assert.equal(result.results[1].kind, 'error');
});

test('an exception for one advisory cannot hide another advisory on the same package', () => {
  const report = { ...npmFinding, vulnerabilities: { demo: { severity: 'high', via: [...npmFinding.vulnerabilities.demo.via, { source: 456, severity: 'high', url: 'https://github.com/advisories/GHSA-other' }] } } };
  assert.equal(run({ '.': { status: 1, stdout: JSON.stringify(report) } }, [exception]).code, 1);
});

// Each CI target must independently affect the exit status; auditing the root
// package alone must not make a broken examples, DevTools, or Cargo check green.
for (const target of roots) {
  test(`blocks a finding reported only by ${target}`, () => {
    const report = target.endsWith('src-tauri') ? cargoFinding : npmFinding;
    const result = run({ [target]: { status: 1, stdout: JSON.stringify(report) } });
    assert.equal(result.code, 1);
    assert.deepEqual(result.results.filter(r => r.kind === 'blocked').map(r => r.target), [target]);
    assert.deepEqual(result.results.filter(r => r.kind === 'pass').map(r => r.target), roots.filter(root => root !== target));
    assert.deepEqual(result.calls.map(c => c.cwd), roots);
  });

  test(`fails closed when only ${target} cannot run its audit tool`, () => {
    const result = run({ [target]: { status: null, error: new Error('tool unavailable') } });
    assert.equal(result.code, 2);
    assert.deepEqual(result.results.filter(r => r.kind === 'error').map(r => r.target), [target]);
    assert.deepEqual(result.calls.map(c => c.cwd), roots);
  });
}

test('invalid policy stops before any audit tool or network request', () => {
  const result = run({}, [{ ...exception, expires: '2026-12-29' }]);
  assert.equal(result.code, 2);
  assert.deepEqual(result.calls, []);
  assert.equal(result.results[0].target, 'policy');
});

test('distinguishes an unsupported RustSec CVSS version from a blocked lockfile without echoing stderr', () => {
  const result = run({ [roots[5]]: { status: 1, stdout: '', stderr: 'private path: unsupported CVSS version: 4.0' } });
  assert.equal(result.code, 2);
  assert.equal(result.results[5].kind, 'error');
  assert.match(result.results[5].message, /unsupported CVSS version: 4.0/);
  assert.doesNotMatch(result.results[5].message, /private path/);
});
