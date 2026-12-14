import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSites, downgrade } from '../scripts/negative-controls.mjs';

// The audit tool had two defects that made its verdict worthless: it read the
// severity as a literal (so five conditional checks were invisible), and it
// mutated the working tree while running the suite in an unmutated copy. These
// tests pin the parser; the runtime override is exercised by `--run`.
const sample = `
makeCheck('LITERAL', 'fail', 'x');
makeCheck(\n  'CONDITIONAL',\n  required ? 'fail' : 'warn',\n  'y'
);
add('SHARED_A', 'fail', 'z');
makeCheck(record.kind === 'decision' ? 'DECISION_OPEN' : 'GAP_OPEN', 'fail', 'q');
makeCheck('WARNING', 'warn', 'w');
`;

test('checkSites sees literal, conditional and ternary codes', () => {
  const sites = checkSites(sample);
  const blocking = sites.filter((site) => site.blocking).map((site) => site.code).sort();
  assert.deepEqual(blocking, ['CONDITIONAL', 'DECISION_OPEN', 'GAP_OPEN', 'LITERAL', 'SHARED_A']);
  assert.ok(sites.find((site) => site.code === 'GAP_OPEN').shared, 'ternary site is shared');
});

test('downgrade replaces the severity argument, any shape', () => {
  const literal = downgrade(sample, 'LITERAL');
  assert.match(literal.text, /makeCheck\('LITERAL',\s*'warn'/);
  const conditional = downgrade(sample, 'CONDITIONAL');
  assert.match(conditional.text, /makeCheck\(\s*'CONDITIONAL',\s*'warn'\s*,\s*'y'/);
  assert.equal(literal.count, 1);
});

test('a WARN check is not a blocking site', () => {
  const sites = checkSites(sample);
  assert.ok(!sites.some((site) => site.code === 'WARNING' && site.blocking));
});
