import path from "node:path";
import type {
  ArchitectureRoute,
  DocumentationDriftFinding,
  DocumentationDriftReport,
  FileMap,
} from "./types.js";

export function skippedDocumentationDrift(): DocumentationDriftReport {
  return {
    status: "not_run",
    checkedAt: null,
    docsChecked: [],
    driftCount: 0,
    findings: [],
    summary: "Documentation drift was not selected. This is not a passed check.",
  };
}

function normalizePath(value: string): string {
  return path.posix.normalize(value.replace(/\\/g, "/")).replace(/^\.\//, "").replace(/^\/+/, "");
}

function docFiles(files: FileMap): string[] {
  return Object.keys(files)
    .filter((file) => /(^|\/)README\.md$/i.test(file) || /(^|\/)docs\/.*\.md$/i.test(file))
    .sort()
    .slice(0, 20);
}

function scriptsFromPackage(files: FileMap): Record<string, string> {
  try {
    const pkg = JSON.parse(files["package.json"] ?? "{}") as { scripts?: Record<string, string> };
    return pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
  } catch {
    return {};
  }
}

function routeMentioned(docs: Array<{ content: string }>, routePath: string): boolean {
  const escaped = routePath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(^|[^A-Za-z0-9_-])${escaped}(?=$|[^A-Za-z0-9_-])`);
  return docs.some((doc) => pattern.test(doc.content));
}

/**
 * Deterministic documentation-vs-implementation drift check. It compares
 * documented local links, npm scripts, and endpoint mentions with the bundle.
 */
export function checkDocumentationDrift(files: FileMap, routes: ArchitectureRoute[]): DocumentationDriftReport {
  const checkedAt = new Date().toISOString();
  const docs = docFiles(files);
  const findings: DocumentationDriftFinding[] = [];
  const seen = new Set<string>();
  const add = (finding: DocumentationDriftFinding) => {
    if (seen.has(finding.id)) return;
    seen.add(finding.id);
    findings.push(finding);
  };

  if (docs.length === 0) {
    add({
      id: "DOC_DRIFT:missing_docs", kind: "missing_docs", severity: "warning",
      title: "No project documentation found",
      detail: "Spec Screen could not find a README.md or docs/*.md file to compare with the implementation.",
      evidence: "Expected README.md or docs/**/*.md in the project bundle.",
    });
  }

  const scripts = scriptsFromPackage(files);
  const concreteRoutes = routes.filter((route) => route.path !== "*" && !route.path.includes("/*"));
  const concretePaths = new Set(concreteRoutes.map((route) => route.path.replace(/\/+$/, "") || "/"));
  const docsWithContent = docs.map((file) => ({ file, content: files[file] ?? "" }));

  for (const { file, content } of docsWithContent) {
    const docDir = path.posix.dirname(file);

    for (const match of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const rawTarget = match[1].trim().split(/\s+/)[0];
      if (!rawTarget || /^(?:https?:|mailto:|#)/i.test(rawTarget)) continue;
      const withoutAnchor = rawTarget.split("#")[0].split("?")[0];
      if (!withoutAnchor) continue;
      const resolved = withoutAnchor.startsWith("/")
        ? normalizePath(withoutAnchor)
        : normalizePath(path.posix.join(docDir === "." ? "" : docDir, withoutAnchor));
      const exists = Boolean(files[resolved]) || Object.keys(files).some((candidate) => candidate.startsWith(`${resolved.replace(/\/$/, "")}/`));
      if (!exists) {
        add({
          id: `DOC_DRIFT:missing_file:${file}:${resolved}`, kind: "missing_file", severity: "warning",
          title: `Documentation links to a missing path: ${resolved}`,
          detail: `${file} references ${resolved}, but that path is not in the project bundle.`,
          evidence: rawTarget, docFile: file, targetFile: resolved,
        });
      }
    }

    for (const match of content.matchAll(/npm run\s+([A-Za-z0-9:_-]+)/g)) {
      const script = match[1];
      if (!Object.prototype.hasOwnProperty.call(scripts, script)) {
        add({
          id: `DOC_DRIFT:missing_script:${file}:${script}`, kind: "missing_script", severity: "warning",
          title: `Documented npm script is missing: ${script}`,
          detail: `${file} tells users to run npm run ${script}, but package.json does not define that script.`,
          evidence: match[0], docFile: file, targetFile: "package.json",
        });
      }
    }

    for (const match of content.matchAll(/`(?:GET|POST|PUT|PATCH|DELETE)?\s*(\/[A-Za-z0-9_:\-.*]+(?:\/[A-Za-z0-9_:\-.*]+)*)`/g)) {
      const endpoint = match[1].replace(/\/+$/, "") || "/";
      const isRoutePrefix = [...concretePaths].some((candidate) => candidate.startsWith(`${endpoint}/`));
      if (endpoint === "/" || concretePaths.has(endpoint) || isRoutePrefix) continue;
      add({
        id: `DOC_DRIFT:missing_endpoint:${file}:${endpoint}`, kind: "missing_endpoint", severity: "warning",
        title: `Documented endpoint is not implemented: ${endpoint}`,
        detail: `${file} documents ${endpoint}, but no matching Express route was found in the bundle.`,
        evidence: match[0], docFile: file, targetFile: "server routes",
      });
    }
  }

  for (const route of concreteRoutes) {
    if (!routeMentioned(docsWithContent, route.path)) {
      add({
        id: `DOC_DRIFT:undocumented_endpoint:${route.method}:${route.path}`, kind: "undocumented_endpoint", severity: "warning",
        title: `Implemented route is undocumented: ${route.method} ${route.path}`,
        detail: `${route.file} implements ${route.method} ${route.path}, but no project document mentions that endpoint.`,
        evidence: `${route.method} ${route.path} · ${route.file}`, targetFile: route.file,
      });
    }
  }

  return {
    status: "checked",
    checkedAt,
    docsChecked: docs,
    driftCount: findings.length,
    findings,
    summary: docs.length === 0
      ? "No README.md or docs/*.md files were available to compare."
      : findings.length === 0
        ? `No documentation drift found across ${docs.length} document${docs.length === 1 ? "" : "s"}.`
        : `${findings.length} drift item${findings.length === 1 ? "" : "s"} found across ${docs.length} document${docs.length === 1 ? "" : "s"}.`,
  };
}

export interface DocumentationFixResult {
  files: FileMap;
  applied: Array<{ file: string; title: string; endpoints: string[] }>;
}

const API_SECTION = "## API endpoints";

function endpointLabel(finding: DocumentationDriftFinding): string {
  const evidence = finding.evidence.split("·")[0]?.trim() ?? "";
  if (evidence) return evidence;
  const match = finding.title.match(/undocumented:\s*(.+)$/i);
  return match?.[1]?.trim() ?? "";
}

function insertEndpointBullets(content: string, endpoints: string[]): string {
  const bullets = endpoints.map((endpoint) => `- \`${endpoint}\``).join("\n");
  const headingIndex = content.indexOf(API_SECTION);
  if (headingIndex === -1) {
    return `${content.replace(/\s*$/, "")}${content.trim() ? "\n\n" : ""}${API_SECTION}\n\n${bullets}\n`;
  }
  const afterHeading = headingIndex + API_SECTION.length;
  const nextHeading = content.indexOf("\n## ", afterHeading);
  if (nextHeading === -1) {
    return `${content.replace(/\s*$/, "")}\n${bullets}\n`;
  }
  return `${content.slice(0, nextHeading).replace(/\s*$/, "")}\n${bullets}\n${content.slice(nextHeading)}`;
}

/**
 * Deterministic documentation repairs for drift the scanner can resolve safely:
 * undocumented Express routes are appended to the project README, and a missing
 * README is created. Other drift kinds stay manual.
 */
export function applyDocumentationFixes(files: FileMap, drift: DocumentationDriftReport, findingIds?: string[]): DocumentationFixResult {
  const next: FileMap = { ...files };
  const applied: DocumentationFixResult["applied"] = [];
  const selected = findingIds ? new Set(findingIds) : null;
  const inScope = (finding: DocumentationDriftFinding) => !selected || selected.has(finding.id);
  const undocumented = drift.findings.filter((finding) => finding.kind === "undocumented_endpoint" && inScope(finding));
  const missingDocs = drift.findings.some((finding) => finding.kind === "missing_docs" && inScope(finding));
  if (!undocumented.length && !missingDocs) return { files: next, applied };

  const existingReadme = Object.keys(next).find((file) => /^readme\.md$/i.test(file))
    ?? Object.keys(next).filter((file) => /(^|\/)readme\.md$/i.test(file)).sort()[0];
  const target = existingReadme ?? "README.md";
  let content = next[target] ?? "";

  if (!existingReadme) {
    let projectName = "Project";
    try {
      const pkg = JSON.parse(next["package.json"] ?? "{}") as { name?: unknown };
      if (typeof pkg.name === "string" && pkg.name.trim()) projectName = pkg.name.trim().replace(/^@[^/]+\//, "");
    } catch { /* fall back to the generic title */ }
    content = `# ${projectName}\n\nProject documentation created by Spec Screen.\n`;
  }

  const endpoints = [...new Set(undocumented.map(endpointLabel).filter(Boolean))].filter((endpoint) => !content.includes(endpoint));
  if (endpoints.length) content = insertEndpointBullets(content, endpoints);
  next[target] = content;

  if (!existingReadme) {
    applied.push({ file: target, title: `Create ${target} and document implemented endpoints`, endpoints });
  } else if (endpoints.length) {
    applied.push({ file: target, title: `Document ${endpoints.length} implemented endpoint${endpoints.length === 1 ? "" : "s"} in ${target}`, endpoints });
  }
  return { files: next, applied };
}
