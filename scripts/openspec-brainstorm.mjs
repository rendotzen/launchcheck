#!/usr/bin/env node
import { ROOT, runOpenSpec } from "./openspec-lib.mjs";

// Spec Screen's Brainstorm alias for OpenSpec's explore/create instruction surface.
const args = process.argv.slice(2);
const command = args.length ? args : ["instructions", "create", "--json"];
const result = runOpenSpec(command, { cwd: ROOT });
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
process.exit(result.status);
