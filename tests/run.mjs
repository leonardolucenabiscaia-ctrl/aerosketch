// Run: node tests/run.mjs   (Node 18+). Same suite as validate.html.
import { ALL_TESTS } from '../js/validation.js';

let failed = 0;
for (const t of ALL_TESTS) {
  const t0 = performance.now();
  const r = await t();
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}  (${secs}s)\n      ${r.details}`);
  if (!r.pass) failed++;
}
console.log(failed ? `\n${failed} test(s) failed` : '\nAll tests passed');
process.exit(failed ? 1 : 0);
