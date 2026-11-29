#!/usr/bin/env node
/**
 * Runs the report card engine's 17 prototype checks (shared runChecks()).
 *
 *   node scripts/report-card-engine-checks.cjs
 *
 * Uses the server's vendored copy through ts-node (server/node_modules) in
 * transpile-only mode. Without ts-node, compile the server (npm run build
 * --prefix server) and the script falls back to server/dist.
 */
"use strict";

const path = require("path");
const fs = require("fs");

const ROOT = path.resolve(__dirname, "..");
const vendored = path.join(ROOT, "server", "src", "vendor", "report-card-engine", "checks.ts");
const compiled = path.join(ROOT, "server", "dist", "vendor", "report-card-engine", "checks.js");

function loadChecks() {
  try {
    const tsNode = require(require.resolve("ts-node", { paths: [path.join(ROOT, "server")] }));
    tsNode.register({ transpileOnly: true, project: path.join(ROOT, "server", "tsconfig.json"), compilerOptions: { module: "commonjs" } });
    return require(vendored);
  } catch (e) {
    if (fs.existsSync(compiled)) return require(compiled);
    console.error("Could not load the engine: ts-node is not installed and server/dist has no compiled copy.");
    console.error("Install the server dependencies (npm install --prefix server) or build it (npm run build --prefix server).");
    console.error(String(e && e.message ? e.message : e));
    process.exit(2);
  }
}

const { runChecks, CHECK_COUNT } = loadChecks();
const rows = runChecks();
let failed = 0;
for (const r of rows) {
  if (!r.pass) failed++;
  console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}\n      expected ${r.expected} | got ${r.actual}  [${r.source}]`);
}
if (rows.length < CHECK_COUNT) {
  failed++;
  console.log(`FAIL  expected ${CHECK_COUNT} checks, ran ${rows.length}`);
}
console.log(`\n${rows.length - failed}/${rows.length} checks passed`);
process.exit(failed ? 1 : 0);
