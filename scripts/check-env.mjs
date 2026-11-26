#!/usr/bin/env node
// Usage: node scripts/check-env.mjs [--file path ...] VAR1 VAR2 ...
// Prints SET or MISSING per variable. NEVER prints values. Exit 1 if any are missing.
import { readFileSync, existsSync } from "node:fs";

const args = process.argv.slice(2);
const files = [];
const names = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--file") files.push(args[++i]);
  else names.push(args[i]);
}

const fromFiles = {};
for (const f of files) {
  if (!existsSync(f)) {
    console.log(`file not found: ${f}`);
    continue;
  }
  for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m) fromFiles[m[1]] = m[2].replace(/\s+#.*$/, "").replace(/^['"]|['"]$/g, "").trim();
  }
}

let missing = 0;
for (const n of names) {
  const v = process.env[n] ?? fromFiles[n];
  const ok = typeof v === "string" && v.length > 0;
  if (!ok) missing++;
  console.log(`${n}: ${ok ? "SET" : "MISSING"}`);
}
process.exit(missing ? 1 : 0);
