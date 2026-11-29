#!/usr/bin/env node
/**
 * Copies the shared report card engine (shared/report-card-engine/src) into
 * the server and client vendor folders, each file with a DO-NOT-EDIT header.
 * Files that no longer exist in shared/ are removed from the vendor folders.
 *
 *   node scripts/sync-report-card-engine.cjs           # sync
 *   node scripts/sync-report-card-engine.cjs --check   # exit 1 if a vendored copy is stale
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "shared", "report-card-engine", "src");
const TARGETS = [path.join(ROOT, "server", "src", "vendor", "report-card-engine"), path.join(ROOT, "client", "src", "vendor", "report-card-engine")];
const HEADER_MARK = "DO NOT EDIT - synced from shared/report-card-engine";
const check = process.argv.includes("--check");

function header(file, body) {
  const sha = crypto.createHash("sha256").update(body).digest("hex");
  return `// ${HEADER_MARK}/src/${file}\n// Re-sync with: node scripts/sync-report-card-engine.cjs\n// sha256:${sha}\n`;
}

if (!fs.existsSync(SRC)) {
  console.error(`sync-report-card-engine: ${path.relative(ROOT, SRC)} not found`);
  process.exit(1);
}
const files = fs
  .readdirSync(SRC)
  .filter((f) => f.endsWith(".ts"))
  .sort();

let stale = 0;
for (const dir of TARGETS) {
  if (!check) fs.mkdirSync(dir, { recursive: true });
  for (const f of files) {
    const body = fs.readFileSync(path.join(SRC, f), "utf8");
    const next = header(f, body) + body;
    const dest = path.join(dir, f);
    const cur = fs.existsSync(dest) ? fs.readFileSync(dest, "utf8") : null;
    if (cur === next) continue;
    stale++;
    if (check) console.error(`stale: ${path.relative(ROOT, dest)}`);
    else fs.writeFileSync(dest, next);
  }
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith(".ts") || files.includes(f)) continue;
      const dest = path.join(dir, f);
      // Only remove files this script generated.
      if (!fs.readFileSync(dest, "utf8").includes(HEADER_MARK)) continue;
      stale++;
      if (check) console.error(`orphan: ${path.relative(ROOT, dest)}`);
      else fs.unlinkSync(dest);
    }
  }
}

if (check) {
  if (stale) {
    console.error(`${stale} vendored engine file(s) out of date. Run: node scripts/sync-report-card-engine.cjs`);
    process.exit(1);
  }
  console.log("report-card-engine: vendored copies are up to date");
} else {
  console.log(`report-card-engine: synced ${files.length} files into ${TARGETS.length} vendor folders (${stale} written/removed)`);
}
