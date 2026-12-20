import { createTwoFilesPatch } from "diff";
import { publicReport, scanFiles } from "./scanner.js";
import type { AppliedFix, FileMap, FixResult } from "./types.js";

export function applySafeFixes(input: FileMap): FixResult {
  const files: FileMap = { ...input };
  const applied: AppliedFix[] = [];
  const seen = new Set<string>();
  const before = scanFiles(files);
  const original = { ...files };

  for (let pass = 0; pass < 24; pass += 1) {
    const report = scanFiles(files);
    const finding = report.findings.find((item) => item.autofix && item.repair && !seen.has(item.id));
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
      applied.push({ ruleId: finding.ruleId, title: finding.title, file, summary: finding.fixSummary });
    }
  }

  const report = scanFiles(files);
  const changedFiles = [...new Set([...Object.keys(original), ...Object.keys(files)])].filter((file) => original[file] !== files[file]);
  const diff = changedFiles.map((file) => {
    const oldContent = original[file] ?? "";
    const newContent = files[file] ?? "";
    return createTwoFilesPatch(`a/${file}`, `b/${file}`, oldContent, newContent, "", "", { context: 2 });
  }).join("\n");

  return { files, report: publicReport(report), applied, diff };
}
