import { createTwoFilesPatch } from "diff";
import { applyDocumentationFixes } from "./docDrift.js";
import { publicReport, scanFiles } from "./scanner.js";
import { verifyStaticFixes } from "./verification.js";
import type { AppliedFix, FileMap, Finding, FixResult, ScanOptions } from "./types.js";

export interface FixScope {
  /** Only apply repairs for these finding IDs. Omit to consider every finding. */
  findingIds?: string[];
  /** Only apply deterministic documentation repairs for these drift finding IDs. */
  driftIds?: string[];
}

function inScope(finding: Finding, scope: FixScope): boolean {
  if (!scope.findingIds) return true;
  return scope.findingIds.includes(finding.id);
}

function buildDiff(original: FileMap, files: FileMap): string {
  const changedFiles = [...new Set([...Object.keys(original), ...Object.keys(files)])].filter((file) => original[file] !== files[file]);
  return changedFiles.map((file) => {
    const oldContent = original[file] ?? "";
    const newContent = files[file] ?? "";
    return createTwoFilesPatch(`a/${file}`, `b/${file}`, oldContent, newContent, "", "", { context: 2 });
  }).join("\n");
}

export function applySafeFixes(input: FileMap, options: ScanOptions = {}, scope: FixScope = {}): FixResult {
  const files: FileMap = { ...input };
  const applied: AppliedFix[] = [];
  const seen = new Set<string>();
  const original = { ...files };

  for (let pass = 0; pass < 24; pass += 1) {
    const report = scanFiles(files, options);
    const finding = report.findings.find((item) => item.autofix && item.repair && !seen.has(item.id) && inScope(item, scope));
    if (!finding?.repair) break;
    seen.add(finding.id);
    const { file, edits } = finding.repair;
    let content = files[file] ?? "";
    let changed = false;
    for (const edit of edits) {
      if (!edit.find || !content.includes(edit.find)) continue;
      const next = content.split(edit.find).join(edit.replace);
      if (next !== content) {
        content = next;
        changed = true;
      }
    }
    if (changed) {
      files[file] = content;
      applied.push({ findingId: finding.id, ruleId: finding.ruleId, title: finding.title, file, summary: finding.fixSummary });
    }
  }

  const report = scanFiles(files, options);
  return {
    files,
    report: publicReport(report),
    applied,
    diff: buildDiff(original, files),
    verification: verifyStaticFixes(files, applied),
  };
}

/**
 * Apply only the selected findings and documentation drift items. The Find and Fix
 * view uses this so one command can repair a mixed selection of code and docs.
 */
export function applySelectedFixes(input: FileMap, options: ScanOptions = {}, scope: FixScope = {}): FixResult {
  const original = { ...input };
  const workingOptions: ScanOptions = {
    ...options,
    ...(scope.driftIds && scope.driftIds.length > 0 ? { runDocumentationDrift: true } : {}),
  };

  const safe = applySafeFixes(input, workingOptions, { findingIds: scope.findingIds });
  let files = safe.files;
  const applied: AppliedFix[] = [...safe.applied];

  if (scope.driftIds && scope.driftIds.length > 0) {
    const before = scanFiles(files, workingOptions);
    const docs = applyDocumentationFixes(files, before.documentationDrift, scope.driftIds);
    if (docs.applied.length > 0) {
      files = docs.files;
      for (const doc of docs.applied) {
        applied.push({
          findingId: `doc:${doc.file}:${doc.title}`,
          ruleId: "DOC_UPDATE",
          title: doc.title,
          file: doc.file,
          summary: doc.endpoints.length ? doc.endpoints.join(", ") : "README created",
        });
      }
    }
  }

  const report = scanFiles(files, workingOptions);
  const verification = verifyStaticFixes(files, applied);
  if (scope.driftIds && scope.driftIds.length > 0) {
    verification.fixes = verification.fixes.map((fix) => (
      fix.findingId.startsWith("doc:") ? { ...fix, status: "resolved_static" as const } : fix
    ));
  }

  return {
    files,
    report: publicReport(report),
    applied,
    diff: buildDiff(original, files),
    verification,
  };
}
