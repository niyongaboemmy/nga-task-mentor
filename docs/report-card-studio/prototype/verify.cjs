// Runs the engine checks in Node: node verify.cjs
const E = require("./engine.js");
const P = require("./presets.js");
const rows = P.runChecks(E);
let failed = 0;
for (const r of rows) {
  if (!r.pass) failed++;
  console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}\n      expected ${r.expected} | got ${r.actual}  [${r.source}]`);
}
console.log(`\n${rows.length - failed}/${rows.length} checks passed`);
process.exit(failed ? 1 : 0);
