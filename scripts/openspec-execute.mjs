#!/usr/bin/env node
import { ROOT, runOpenSpec } from "./openspec-lib.mjs";

// Spec Screen's Execute alias for OpenSpec's apply instruction surface.
const args = process.argv.slice(2);
if (!args.length) {
  console.error("Usage: npm run openspec:execute -- --change <id>");
  process.exit(2);
}
const command = args[0] === "--change"
  ? ["instructions", "apply", ...args, "--json"]
  : ["instructions", "apply", "--change", ...args, "--json"];
const result = runOpenSpec(command, { cwd: ROOT });
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
process.exit(result.status);
