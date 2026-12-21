import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildApplyPrompt,
  buildExplorePrompt,
  getLocalAgentStatus,
  readWorkspaceBundle,
} from "../server/runner/agent.js";

describe("local coding agent adapter", () => {
  it("reports unavailable gracefully when OPENCODE_BIN is missing", async () => {
    const previous = process.env.OPENCODE_BIN;
    process.env.OPENCODE_BIN = "/definitely/missing/opencode-binary";
    try {
      const status = await getLocalAgentStatus();
      expect(status.available).toBe(false);
      expect(status.name).toBe("opencode");
      expect(status.reason).toMatch(/not found/i);
    } finally {
      if (previous === undefined) delete process.env.OPENCODE_BIN;
      else process.env.OPENCODE_BIN = previous;
    }
  });

  it("reads project files back from an isolated OpenSpec workspace while skipping internal dirs", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-screen-agent-test-"));
    try {
      fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "demo" }));
      fs.mkdirSync(path.join(tmp, "server"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "server", "index.js"), "console.log('ok');");
      fs.mkdirSync(path.join(tmp, "openspec", "changes"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "openspec", "config.yaml"), "schema: spec-driven\n");
      fs.mkdirSync(path.join(tmp, "node_modules", "pkg"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "node_modules", "pkg", "index.js"), "ignored");

      const bundle = readWorkspaceBundle(tmp);
      expect(Object.keys(bundle).sort()).toEqual(["package.json", "server/index.js"]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("builds OpenSpec explore and apply prompts with findings and safety guardrails", () => {
    const findings = [{ ruleId: "PKG_START", title: "Missing start script", severity: "blocker" as const, file: "package.json" }];
    const explore = buildExplorePrompt("Tasklight", "tasklight-1234", findings, "Fix startup");
    expect(explore).toContain("OpenSpec explore");
    expect(explore).toContain("tasklight-1234");
    expect(explore).toContain("PKG_START");
    expect(explore).toContain("do NOT modify source files");

    const apply = buildApplyPrompt({
      projectName: "Tasklight",
      changeId: "tasklight-1234",
      proposalTitle: "Add start script",
      findings,
      applyContext: '{"state":"ready"}',
    });
    expect(apply).toContain("OpenSpec apply");
    expect(apply).toContain("Add start script");
    expect(apply).toContain("Do NOT claim runtime tests passed");
  });
});
