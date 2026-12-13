// npm test: runs every test file in turn and fails if any check fails.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const files = ['unit.test.mjs', 'ui.test.mjs', 'autofill.test.mjs', 'mcp.test.mjs', 'tunnel.test.mjs', 'formhands.test.mjs'];
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(here, f)], { stdio: 'inherit' });
  if (r.status !== 0) { failed++; console.log(`  -> ${f} failed (exit ${r.status})`); }
}
console.log(failed ? `\n${failed} of ${files.length} test files failed.` : `\nAll ${files.length} test files passed.`);
process.exitCode = failed ? 1 : 0;
