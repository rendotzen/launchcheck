import path from "node:path";
import type {
  ArchitectureComponent,
  ArchitectureReport,
  ArchitectureRoute,
  FileMap,
  ScanReport,
} from "./types.js";

function safeLabel(value: string, max = 54): string {
  return value
    .replace(/["`<>]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function methodOf(value: string): ArchitectureRoute["method"] | null {
  const upper = value.toUpperCase();
  return ["GET", "POST", "PUT", "PATCH", "DELETE", "ALL"].includes(upper) ? upper as ArchitectureRoute["method"] : null;
}

function findServerEntry(files: FileMap): string | null {
  const candidates = Object.keys(files).filter((file) => /(^|\/)(server|api)(?:\/index)?\.(?:[cm]?[jt]sx?)$/.test(file) || /^server\//.test(file));
  return candidates.sort((a, b) => {
    const score = (file: string) => file === "server/index.js" || file === "server/index.ts" ? 0 : file.startsWith("server/") ? 1 : 2;
    return score(a) - score(b) || a.localeCompare(b);
  })[0] ?? null;
}

function findClientEntry(files: FileMap): string | null {
  const keys = Object.keys(files);
  return keys.find((file) => /^src\/App\.(?:jsx?|tsx?)$/.test(file))
    ?? keys.find((file) => /^src\/(?:main|index)\.(?:jsx?|tsx?)$/.test(file))
    ?? keys.find((file) => /^(?:public|src)\/index\.html$/.test(file))
    ?? null;
}

export function extractServerRoutes(files: FileMap): ArchitectureRoute[] {
  const routes: ArchitectureRoute[] = [];
  const seen = new Set<string>();
  const serverFiles = Object.keys(files).filter((file) => /\.(?:[cm]?[jt]sx?)$/.test(file) && !/^src\//.test(file) && !/(?:^|\/)(?:test|tests|__tests__)\//.test(file));
  for (const file of serverFiles.sort()) {
    const source = files[file];
    const routePattern = /\b(?:app|router)\.(get|post|put|patch|delete|all)\(\s*['"]([^'"]+)['"]/g;
    for (const match of source.matchAll(routePattern)) {
      const method = methodOf(match[1]);
      const routePath = match[2].trim();
      if (!method || !routePath.startsWith("/")) continue;
      const key = `${method} ${routePath}`;
      if (seen.has(key)) continue;
      seen.add(key);
      routes.push({ method, path: routePath, file });
    }
  }
  return routes.slice(0, 80);
}

function inferFeatures(files: FileMap, report: Pick<ScanReport, "stack" | "findings">): string[] {
  const features: string[] = [];
  const keys = Object.keys(files);
  if (report.stack.frontend !== "Static web") features.push(`${report.stack.frontend} client`);
  if (report.stack.backend !== "Not detected") features.push(`${report.stack.backend} server`);
  if (!report.stack.target.includes("missing")) features.push(`${report.stack.target} deployment blueprint`);
  if (keys.some((file) => /\.env\.production(?:\.local)?$/.test(file))) features.push("Production environment configuration");
  if (keys.some((file) => /(^|\/)(?:README|readme)\.md$/.test(file) || /^docs\//.test(file))) features.push("Project documentation");
  if (keys.some((file) => /(?:^|\/)(?:tests?|__tests__)\//.test(file) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file))) features.push("Automated test files");
  if (report.findings.some((finding) => finding.ruleId === "SECRET_EXPOSURE")) features.push("Public environment exposure check flagged");
  return features;
}

/** Build a deterministic Mermaid architecture graph from the uploaded bundle only. */
export function generateArchitecture(files: FileMap, report: Pick<ScanReport, "stack" | "findings">): ArchitectureReport {
  const generatedAt = new Date().toISOString();
  const routes = extractServerRoutes(files);
  const clientEntry = findClientEntry(files);
  const serverEntry = findServerEntry(files);
  const components: ArchitectureComponent[] = [];
  const lines: string[] = ["flowchart LR", '  User(["Browser user"])'];
  const clientLabel = `${report.stack.frontend} UI${clientEntry ? ` - ${clientEntry}` : ""}`;
  const serverLabel = `${report.stack.backend}${serverEntry ? ` - ${serverEntry}` : " - not detected"}`;

  components.push({ id: "user", label: "Browser user", kind: "client", detail: "Entry point for the deployed application." });
  components.push({ id: "ui", label: clientLabel, kind: "client", detail: clientEntry ?? "No client entry file detected." });
  components.push({ id: "api", label: serverLabel, kind: "server", detail: serverEntry ?? "No server entry file detected." });

  lines.push(`  subgraph Client["Client - ${safeLabel(report.stack.frontend)}"]`);
  lines.push(`    UI["${safeLabel(clientLabel, 72)}"]`);
  lines.push("  end");
  lines.push(`  subgraph Server["Server - ${safeLabel(report.stack.backend)}"]`);
  lines.push(`    API["${safeLabel(serverLabel, 72)}"]`);
  routes.forEach((route, index) => {
    const label = `${route.method} ${route.path}`;
    const id = `R${index}`;
    lines.push(`    ${id}["${safeLabel(label)}"]`);
    components.push({ id: id.toLowerCase(), label, kind: "route", detail: route.file });
  });
  lines.push("  end");

  const target = report.stack.target.replace(/\s*\(blueprint missing\)/i, "");
  lines.push(`  subgraph Delivery["Delivery - ${safeLabel(target)}"]`);
  lines.push(`    Render["${safeLabel(target)} web service"]`);
  lines.push('    Static["Built static assets"]');
  lines.push("  end");
  components.push({ id: "render", label: `${target} web service`, kind: "delivery", detail: report.stack.target });
  components.push({ id: "static", label: "Built static assets", kind: "asset", detail: files["vite.config.ts"] || files["vite.config.js"] ? "Vite build output" : "Static asset serving" });

  lines.push("  User --> UI");
  lines.push("  UI -->|HTTP| API");
  routes.forEach((_route, index) => lines.push(`  API --> R${index}`));
  lines.push("  Render --> API");
  lines.push("  API --> Static");
  lines.push("  Static --> UI");
  lines.push("  classDef client fill:#e8f1df,stroke:#52735f,color:#173326,stroke-width:1.5px");
  lines.push("  classDef server fill:#fff5df,stroke:#c38b2b,color:#5c3b0b,stroke-width:1.5px");
  lines.push("  classDef route fill:#fffdf8,stroke:#b9c8b8,color:#294638,stroke-width:1px");
  lines.push("  classDef delivery fill:#f2f5fb,stroke:#6e86a9,color:#2d4260,stroke-width:1.5px");
  lines.push("  classDef asset fill:#eef7e8,stroke:#7aa66c,color:#2e5530,stroke-width:1px");
  lines.push("  class User,UI client");
  lines.push("  class API server");
  if (routes.length) lines.push(`  class ${routes.map((_route, index) => `R${index}`).join(",")} route`);
  lines.push("  class Render delivery");
  lines.push("  class Static asset");

  const routeText = routes.length ? `${routes.length} route${routes.length === 1 ? "" : "s"}` : "no Express routes detected";
  const summary = `${report.stack.frontend} client and ${report.stack.backend} server with ${routeText}, targeting ${report.stack.target}.`;
  return {
    generatedAt,
    mermaid: lines.join("\n"),
    summary,
    components,
    routes,
    features: inferFeatures(files, report),
  };
}
