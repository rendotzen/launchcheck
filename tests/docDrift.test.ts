import { describe, expect, it } from "vitest";
import { DEMO_FILES } from "../server/engine/demo.js";
import { scanFiles } from "../server/engine/scanner.js";
import { applyDocumentationFixes } from "../server/engine/docDrift.js";

describe("documentation drift", () => {
  it("reports not_run unless explicitly selected", () => {
    const report = scanFiles(DEMO_FILES);
    expect(report.documentationDrift).toMatchObject({ status: "not_run", checkedAt: null, driftCount: 0, findings: [] });
    expect(report.documentationDrift.summary).toMatch(/not selected/i);
  });

  it("finds implemented routes that the README never documents", () => {
    const report = scanFiles(DEMO_FILES, { runDocumentationDrift: true });
    expect(report.documentationDrift.status).toBe("checked");
    expect(report.documentationDrift.docsChecked).toEqual(["README.md"]);
    expect(report.documentationDrift.findings.filter((finding) => finding.kind === "undocumented_endpoint")).toHaveLength(3);
    expect(report.documentationDrift.driftCount).toBeGreaterThanOrEqual(3);
  });

  it("flags missing linked files, scripts, and documented endpoints", () => {
    const files = {
      ...DEMO_FILES,
      "README.md": "# Tasklight\n\nRun `npm run deploy` and call `GET /api/missing`.\nSee [setup](docs/setup.md).\nThe implemented route is `/healthz`.\n",
    };
    const report = scanFiles(files, { runDocumentationDrift: true });
    const kinds = report.documentationDrift.findings.map((finding) => finding.kind);
    expect(kinds).toEqual(expect.arrayContaining(["missing_file", "missing_script", "missing_endpoint", "undocumented_endpoint"]));
    expect(report.documentationDrift.findings.find((finding) => finding.kind === "missing_script")?.evidence).toBe("npm run deploy");
    expect(report.documentationDrift.findings.find((finding) => finding.kind === "missing_file")?.targetFile).toBe("docs/setup.md");
  });

  it("applies deterministic documentation fixes for undocumented endpoints and re-checks clean", () => {
    const report = scanFiles(DEMO_FILES, { runDocumentationDrift: true });
    const fixed = applyDocumentationFixes(DEMO_FILES, report.documentationDrift);
    expect(fixed.applied).toHaveLength(1);
    expect(fixed.applied[0].file).toBe("README.md");
    expect(fixed.applied[0].endpoints).toHaveLength(3);
    expect(fixed.files["README.md"]).toContain("## API endpoints");
    expect(fixed.files["README.md"]).toContain("GET /healthz");
    const after = scanFiles(fixed.files, { runDocumentationDrift: true });
    expect(after.documentationDrift.driftCount).toBe(0);
    expect(applyDocumentationFixes(fixed.files, after.documentationDrift).applied).toHaveLength(0);
  });

  it("applies only the selected documentation drift findings", () => {
    const report = scanFiles(DEMO_FILES, { runDocumentationDrift: true });
    const selected = report.documentationDrift.findings.find((finding) => finding.id.endsWith("GET:/healthz"));
    expect(selected).toBeTruthy();
    const fixed = applyDocumentationFixes(DEMO_FILES, report.documentationDrift, [selected!.id]);
    expect(fixed.applied).toHaveLength(1);
    expect(fixed.applied[0].endpoints).toEqual(["GET /healthz"]);
    expect(fixed.files["README.md"]).toContain("GET /healthz");
    expect(fixed.files["README.md"]).not.toContain("GET /api/tasks");
  });

  it("creates a README when documentation is missing", () => {
    const withoutReadme = { ...DEMO_FILES };
    delete withoutReadme["README.md"];
    const report = scanFiles(withoutReadme, { runDocumentationDrift: true });
    expect(report.documentationDrift.findings.some((finding) => finding.kind === "missing_docs")).toBe(true);
    const fixed = applyDocumentationFixes(withoutReadme, report.documentationDrift);
    expect(fixed.files["README.md"]).toContain("# tasklight-demo");
    expect(fixed.files["README.md"]).toContain("GET /healthz");
  });

  it("derives Brainstorm and Propose items from open work", () => {
    const report = scanFiles(DEMO_FILES, { runDocumentationDrift: true });
    expect(report.brainstormItems.length).toBeGreaterThan(0);
    expect(report.brainstormItems.some((item) => item.stage === "brainstorm")).toBe(true);
    expect(report.brainstormItems.some((item) => item.stage === "propose")).toBe(true);
    expect(report.brainstormItems.every((item) => item.status === "open" && item.summary.length > 20)).toBe(true);
  });
});
