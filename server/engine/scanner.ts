import path from "node:path";
import { parse as parseYaml } from "yaml";
import { generateArchitecture } from "./architecture.js";
import { buildBrainstormItems } from "./brainstorm.js";
import { checkDocumentationDrift, skippedDocumentationDrift } from "./docDrift.js";
import { runDeploymentPreflight, skippedDeploymentPreflight } from "./preflight.js";
import type { Category, FileMap, Finding, PassedCheck, ScanOptions, ScanReport, Severity } from "./types.js";

interface PackageJson {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  main?: string;
  [key: string]: unknown;
}

interface RenderService {
  type?: string;
  buildCommand?: string;
  startCommand?: string;
  healthCheckPath?: string;
  [key: string]: unknown;
}

const LOOPBACK = /^(localhost|127\.0\.0\.1|::1)$/;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function lineAt(text: string, index: number): number {
  return text.slice(0, Math.max(0, index)).split("\n").length;
}

function snippetAt(text: string, index: number, max = 180): string {
  const start = text.lastIndexOf("\n", Math.max(0, index - 1)) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end === -1 ? undefined : end).trim().slice(0, max);
}

function snippetFor(text: string, needle: string): string {
  const idx = text.indexOf(needle);
  return idx >= 0 ? snippetAt(text, idx) : text.split("\n").find((line) => line.trim())?.trim() ?? "";
}

function normalizeKey(file: string): string {
  return file.replace(/^\.\//, "").replace(/^\/+/, "");
}

function parseEnv(text: string): Array<{ key: string; value: string; raw: string; index: number }> {
  const result: Array<{ key: string; value: string; raw: string; index: number }> = [];
  let offset = 0;
  for (const raw of text.split("\n")) {
    const match = raw.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match) result.push({ key: match[1], value: match[2].replace(/^['"]|['"]$/g, ""), raw, index: offset });
    offset += raw.length + 1;
  }
  return result;
}

export function scanFiles(input: FileMap, options: ScanOptions = {}): ScanReport {
  const files: FileMap = Object.fromEntries(Object.entries(input).map(([file, content]) => [normalizeKey(file), content]));
  const findings: Finding[] = [];
  const passed: PassedCheck[] = [];
  const at = new Date().toISOString();

  let pkg: PackageJson | null = null;
  const packageRaw = files["package.json"];
  if (packageRaw === undefined) {
    findings.push({
      id: "PKG_MISSING:package.json", ruleId: "PKG_MISSING", title: "No package.json found", severity: "blocker", category: "build",
      file: "package.json", evidence: "package.json was not included in the bundle.", explanation: "The supported stack needs a package manifest to install dependencies and run build/start commands.",
      impact: "The host has no build or start contract to execute.", fixSummary: "Add a package.json for the project.", autofix: false,
    });
  } else {
    try {
      pkg = JSON.parse(packageRaw) as PackageJson;
    } catch {
      findings.push({
        id: "PKG_INVALID:package.json", ruleId: "PKG_INVALID", title: "package.json is invalid JSON", severity: "blocker", category: "build",
        file: "package.json", line: 1, evidence: snippetFor(packageRaw, "{"), explanation: "The package manifest could not be parsed.",
        impact: "npm cannot install, build, or start the app.", fixSummary: "Repair the JSON syntax in package.json.", autofix: false,
      });
    }
  }

  let renderService: RenderService | null = null;
  const renderRaw = files["render.yaml"];
  if (renderRaw) {
    try {
      const doc = parseYaml(renderRaw) as { services?: RenderService[] };
      renderService = doc?.services?.find((service) => service.type === "web") ?? doc?.services?.[0] ?? null;
      if (!renderService) {
        findings.push({
          id: "RENDER_SERVICE:render.yaml", ruleId: "RENDER_SERVICE", title: "No web service declared", severity: "blocker", category: "config",
          file: "render.yaml", line: 1, evidence: snippetFor(renderRaw, "services:"), explanation: "render.yaml does not declare a web service for the supported Render target.",
          impact: "Render cannot create the expected service from this blueprint.", fixSummary: "Declare a web service with build and start commands.", autofix: false,
        });
      }
    } catch {
      findings.push({
        id: "RENDER_INVALID:render.yaml", ruleId: "RENDER_INVALID", title: "render.yaml could not be parsed", severity: "blocker", category: "config",
        file: "render.yaml", line: 1, evidence: snippetFor(renderRaw, "services:"), explanation: "The Render blueprint contains invalid YAML.",
        impact: "Render cannot read the deployment configuration.", fixSummary: "Repair the YAML syntax in render.yaml.", autofix: false,
      });
    }
  }

  const startCommand = renderService?.startCommand?.trim() ?? "";
  const renderNodeMatch = startCommand.match(/^(?:node|tsx|ts-node)\s+([^\s]+)/);
  const renderEntry = renderNodeMatch ? normalizeKey(renderNodeMatch[1].replace(/^['"]|['"]$/g, "")) : "";
  const candidateEntries = [renderEntry, "server/index.js", "server.js", "src/server.js", "src/server/index.js"].filter(Boolean);
  const serverPath = candidateEntries.find((entry) => files[entry] !== undefined) ?? "";
  const serverCode = serverPath ? files[serverPath] : "";

  const dependencies = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  const hasVite = Boolean(dependencies.vite);
  const hasReact = Boolean(dependencies.react);
  const hasExpress = Boolean(dependencies.express) || /require\(['"]express['"]\)|from ['"]express['"]/.test(serverCode);

  if (pkg) {
    const scripts = pkg.scripts ?? {};
    if (scripts.build?.trim()) {
      passed.push({ id: "PKG_BUILD", title: "Build script is defined", category: "build", file: "package.json" });
    } else {
      const next = { ...pkg, scripts: { ...scripts, build: hasVite ? "vite build" : "npm run build" } };
      const proposed = hasVite ? "vite build" : "";
      findings.push({
        id: "PKG_BUILD:package.json", ruleId: "PKG_BUILD", title: "Missing production build script", severity: "blocker", category: "build",
        file: "package.json", line: lineAt(packageRaw!, packageRaw!.indexOf('"scripts"') >= 0 ? packageRaw!.indexOf('"scripts"') : 0),
        evidence: snippetFor(packageRaw!, '"scripts"'), explanation: "The package manifest has no scripts.build entry, so the host cannot produce the production frontend bundle.",
        impact: "A deploy either stops before the app is built or serves no frontend assets.", fixSummary: proposed ? 'Add "build": "vite build" to package.json.' : "Add a production build command.",
        autofix: Boolean(proposed), ...(proposed ? { repair: { file: "package.json", edits: [{ find: packageRaw!, replace: JSON.stringify(next, null, 2) + "\n" }] } } : {}),
      });
    }

    if (scripts.start?.trim()) {
      passed.push({ id: "PKG_START", title: "Start script is defined", category: "build", file: "package.json" });
    } else {
      let proposed = "";
      if (serverPath) proposed = renderNodeMatch ? startCommand : `node ${serverPath}`;
      const next = proposed ? { ...pkg, scripts: { ...scripts, start: proposed } } : null;
      findings.push({
        id: "PKG_START:package.json", ruleId: "PKG_START", title: "Missing start script for the API server", severity: "blocker", category: "build",
        file: "package.json", line: lineAt(packageRaw!, packageRaw!.indexOf('"scripts"') >= 0 ? packageRaw!.indexOf('"scripts"') : 0),
        evidence: snippetFor(packageRaw!, '"scripts"'), explanation: "The build can finish, but package.json does not define how the production process should start the API and serve the frontend.",
        impact: "The web service exits after build or fails its start command.", fixSummary: proposed ? `Add "start": "${proposed}" to package.json.` : "Define scripts.start with the production server entry.",
        autofix: Boolean(proposed && next), ...(proposed && next ? { repair: { file: "package.json", edits: [{ find: packageRaw!, replace: JSON.stringify(next, null, 2) + "\n" }] } } : {}),
      });
    }
  }

  if (renderService?.buildCommand && pkg?.scripts) {
    const cmdMatch = renderService.buildCommand.match(/npm run ([A-Za-z0-9:_-]+)/);
    const scriptName = cmdMatch?.[1];
    if (scriptName && !pkg.scripts[scriptName]) {
      const original = renderService.buildCommand;
      const repaired = original.replace(`npm run ${scriptName}`, "npm run build");
      findings.push({
        id: "RENDER_BUILD:render.yaml", ruleId: "RENDER_BUILD", title: "Render runs a missing build script", severity: "blocker", category: "config",
        file: "render.yaml", line: lineAt(renderRaw!, renderRaw!.indexOf(original)), evidence: snippetFor(renderRaw!, original),
        explanation: `buildCommand calls "npm run ${scriptName}", but package.json has no matching script.`, impact: "The deployment build fails before the app can start.",
        fixSummary: "Run the existing npm build script in render.yaml.", autofix: true, repair: { file: "render.yaml", edits: [{ find: original, replace: repaired }] },
      });
    }
  }

  if (!serverPath) {
    findings.push({
      id: "RUNTIME_ENTRY:server", ruleId: "RUNTIME_ENTRY", title: "Production server entry could not be located", severity: "blocker", category: "runtime",
      file: renderEntry || "server/index.js", evidence: renderEntry ? `Entry "${renderEntry}" was not found in the bundle.` : "No conventional server entry was found.",
      explanation: "Spec Screen could not follow the production start command to a server file.", impact: "Port, health, and static-file checks cannot be verified.",
      fixSummary: "Include the server entry or point startCommand at the real file.", autofix: false,
    });
  }

  if (serverPath) {
    const listenIndex = serverCode.indexOf(".listen(");
    if (listenIndex < 0) {
      findings.push({
        id: "RUNTIME_LISTEN:server", ruleId: "RUNTIME_LISTEN", title: "No HTTP listener found", severity: "blocker", category: "runtime",
        file: serverPath, line: 1, evidence: snippetFor(serverCode, "const "), explanation: "The server entry never calls .listen(), so the web process cannot accept requests.",
        impact: "Render cannot reach the service.", fixSummary: "Bind the Express app to process.env.PORT and 0.0.0.0.", autofix: false,
      });
    } else {
      const listenTail = serverCode.slice(listenIndex, listenIndex + 260);
      const firstArg = listenTail.match(/\.listen\(\s*([^,\)]+)/)?.[1]?.trim() ?? "";
      const hostMatch = listenTail.match(/\.listen\(\s*[^,]+,\s*(['"])([^'"]+)\1/);
      const host = hostMatch?.[2] ?? "";
      let portOk = /process\.env\.PORT\b/.test(firstArg);
      let portVar = "";
      if (/^[A-Za-z_$][\w$]*$/.test(firstArg)) {
        portVar = firstArg;
        const decl = serverCode.match(new RegExp(`(?:const|let|var)\\s+${escapeRegex(firstArg)}\\s*=\\s*[^;]+`));
        portOk = Boolean(decl && /process\.env\.PORT\b/.test(decl[0]));
      } else if (firstArg.includes("process.env.PORT")) {
        portOk = true;
      }
      const loopback = LOOPBACK.test(host);
      if (portOk && !loopback) {
        passed.push({ id: "RUNTIME_PORT", title: "Server uses the host-assigned port", category: "runtime", file: serverPath });
      } else {
        const edits: Array<{ find: string; replace: string }> = [];
        if (!portOk) {
          if (portVar) {
            const decl = serverCode.match(new RegExp(`((?:const|let|var)\\s+${escapeRegex(portVar)}\\s*=\\s*)(\\d+)`));
            if (decl?.[0]) edits.push({ find: decl[0], replace: decl[0].replace(decl[1], `${decl[1]}process.env.PORT || `) });
          } else if (/^\d+$/.test(firstArg)) {
            edits.push({ find: `.listen(${firstArg}`, replace: `.listen(process.env.PORT || ${firstArg}` });
          }
        }
        if (loopback && hostMatch) {
          edits.push({ find: hostMatch[0], replace: hostMatch[0].replace(hostMatch[1] + host + hostMatch[1], hostMatch[1] + "0.0.0.0" + hostMatch[1]) });
        }
        const evidenceNeedle = !portOk && portVar ? (serverCode.match(new RegExp(`(?:const|let|var)\\s+${escapeRegex(portVar)}\\s*=\\s*\\d+`))?.[0] ?? `.listen(${firstArg}`) : hostMatch?.[0] ?? snippetAt(serverCode, listenIndex);
        const evidenceIndex = serverCode.indexOf(evidenceNeedle);
        findings.push({
          id: "RUNTIME_PORT:" + serverPath, ruleId: "RUNTIME_PORT", title: "Server ignores Render's port and binds to loopback", severity: "blocker", category: "runtime",
          file: serverPath, line: lineAt(serverCode, evidenceIndex >= 0 ? evidenceIndex : listenIndex), evidence: snippetAt(serverCode, evidenceIndex >= 0 ? evidenceIndex : listenIndex),
          explanation: "Render assigns a port through PORT and forwards traffic to the container interface. A hard-coded port or loopback-only listener is unreachable from the proxy.",
          impact: "The process may start locally, but Render's health check and public traffic cannot connect.", fixSummary: "Read process.env.PORT with a local fallback and listen on 0.0.0.0.",
          autofix: edits.length > 0, ...(edits.length ? { repair: { file: serverPath, edits } } : {}),
        });
      }

      if (renderService?.healthCheckPath) {
        const healthPath = renderService.healthCheckPath;
        const routeRegex = new RegExp(`(?:app|router)\\.(?:get|all|use)\\(\\s*['"]${escapeRegex(healthPath)}['"]`, "g");
        const routeMatch = routeRegex.exec(serverCode);
        if (routeMatch) {
          passed.push({ id: "RUNTIME_HEALTH", title: `Health route ${healthPath} is present`, category: "runtime", file: serverPath });
        } else {
          findings.push({
            id: "RUNTIME_HEALTH:" + serverPath, ruleId: "RUNTIME_HEALTH", title: "Configured health check has no matching route", severity: "blocker", category: "runtime",
            file: serverPath, line: 1, evidence: `render.yaml probes ${healthPath}; the server never defines it.`, explanation: "Render will keep polling the configured health path before sending live traffic.",
            impact: "A healthy process can still be marked unavailable or stuck during deploy.", fixSummary: `Add a GET ${healthPath} route returning HTTP 200.`, autofix: false,
          });
        }
      }
    }

    const viteConfig = files["vite.config.ts"] ?? files["vite.config.js"] ?? files["vite.config.mjs"] ?? "";
    const configuredOutDir = viteConfig.match(/outDir\s*:\s*['"]([^'"]+)['"]/)?.[1] ?? "dist";
    const expectedOut = normalizeKey(path.posix.normalize(configuredOutDir));
    const staticPattern = /path\.(?:join|resolve)\(\s*__dirname\s*,\s*['"]([^'"]+)['"]\s*\)/g;
    const mismatches: Array<{ literal: string; raw: string; index: number; resolved: string }> = [];
    let staticSeen = false;
    for (const match of serverCode.matchAll(staticPattern)) {
      const literal = match[1];
      if (!/(public|dist|build)/.test(literal)) continue;
      staticSeen = true;
      const resolved = normalizeKey(path.posix.normalize(path.posix.join(path.posix.dirname(serverPath), literal)));
      if (resolved !== expectedOut && !resolved.startsWith(expectedOut + "/")) mismatches.push({ literal, raw: match[0], index: match.index ?? 0, resolved });
    }
    if (mismatches.length) {
      const first = mismatches[0];
      const replacementFor = (literal: string, resolved: string) => {
        const fileLike = /\.[a-z0-9]+$/i.test(literal);
        const target = fileLike ? path.posix.join(expectedOut, path.posix.basename(resolved)) : expectedOut;
        const relative = path.posix.relative(path.posix.dirname(serverPath), target);
        return relative.startsWith(".") ? relative : `./${relative}`;
      };
      findings.push({
        id: "RUNTIME_STATIC:" + serverPath, ruleId: "RUNTIME_STATIC", title: "Server serves a folder Vite does not build", severity: "blocker", category: "runtime",
        file: serverPath, line: lineAt(serverCode, first.index), evidence: snippetAt(serverCode, first.index),
        explanation: `The server serves "${first.resolved}", but Vite writes production assets to "${expectedOut}". The API can boot while the browser receives a missing page.`,
        impact: "API requests work, but the deployed frontend is blank or returns 404.", fixSummary: `Serve "${expectedOut}" from the server and its SPA fallback.`,
        autofix: true, repair: { file: serverPath, edits: mismatches.map((item) => ({ find: item.literal, replace: replacementFor(item.literal, item.resolved) })) },
      });
    } else if (staticSeen) {
      passed.push({ id: "RUNTIME_STATIC", title: "Server serves Vite's production output", category: "runtime", file: serverPath });
    }
  }

  const prodEnvFiles = Object.keys(files).filter((file) => /\.env\.production(?:\.local)?$/.test(file));
  let localhostFound = false;
  for (const file of prodEnvFiles) {
    const content = files[file];
    for (const entry of parseEnv(content)) {
      if (!/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(?:\/|$)/i.test(entry.value)) continue;
      localhostFound = true;
      const sameOriginSafe = entry.key === "VITE_API_URL" && /import\.meta\.env\.VITE_API_URL\s*(?:\?\?|\|\|)\s*['"]{2}/.test(Object.entries(files).filter(([name]) => /\.(?:jsx?|tsx?)$/.test(name)).map(([, body]) => body).join("\n"));
      findings.push({
        id: `ENV_LOCALHOST:${file}:${entry.key}`, ruleId: "ENV_LOCALHOST", title: "Production frontend still points at localhost", severity: "blocker", category: "network",
        file, line: lineAt(content, entry.index), evidence: entry.raw.trim(), explanation: `${entry.key} is compiled into the browser bundle as a loopback URL. Visitors' browsers will look for the API on their own machine.`,
        impact: "The deployed page loads, but every API request fails outside the developer's laptop.", fixSummary: sameOriginSafe ? "Use the same-origin API by leaving VITE_API_URL empty in production." : "Replace the loopback URL with the public HTTPS API origin.",
        autofix: sameOriginSafe, ...(sameOriginSafe ? { repair: { file, edits: [{ find: entry.raw, replace: `${entry.key}=` }] } } : {}),
      });
    }
  }
  if (!localhostFound) passed.push({ id: "ENV_PRODUCTION", title: "Production environment has no loopback API URLs", category: "network" });

  const referenced = new Set<string>();
  for (const [file, content] of Object.entries(files)) {
    if (!/\.(?:jsx?|tsx?)$/.test(file)) continue;
    for (const match of content.matchAll(/import\.meta\.env\.(VITE_[A-Z0-9_]+)/g)) referenced.add(match[1]);
    if (file === serverPath || /^server\//.test(file)) {
      for (const match of content.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) {
        if (!["PORT", "NODE_ENV"].includes(match[1])) referenced.add(match[1]);
      }
    }
  }
  const exampleRaw = files[".env.example"];
  const declared = new Set(exampleRaw ? parseEnv(exampleRaw).map((entry) => entry.key) : []);
  const missingEnv = [...referenced].filter((key) => !declared.has(key)).sort();
  if (referenced.size && missingEnv.length === 0) {
    passed.push({ id: "ENV_EXAMPLE", title: "Required environment variables are documented", category: "config", file: ".env.example" });
  } else if (missingEnv.length) {
    const header = "# Added by Spec Screen — fill in real values outside version control\n";
    const base = exampleRaw ?? header;
    const next = base.replace(/\s*$/, "\n") + missingEnv.map((key) => `${key}=`).join("\n") + "\n";
    findings.push({
      id: "ENV_UNDECLARED:.env.example", ruleId: "ENV_UNDECLARED", title: "Environment variables are missing from .env.example", severity: "warning", category: "config",
      file: ".env.example", line: exampleRaw ? 1 : undefined, evidence: `Not documented: ${missingEnv.join(", ")}`, explanation: "The app reads variables that a new developer or deployer cannot discover from the example environment file.",
      impact: "Fresh environments start with silent configuration gaps and slower setup.", fixSummary: `Add ${missingEnv.join(", ")} to .env.example without values.`,
      autofix: true, repair: { file: ".env.example", edits: [{ find: base, replace: next }] },
    });
  }

  const secretHits: Array<{ file: string; key: string; raw: string; index: number }> = [];
  for (const [file, content] of Object.entries(files)) {
    if (!/(^|\/)\.env/.test(file)) continue;
    for (const entry of parseEnv(content)) {
      if (/^VITE_/.test(entry.key) && /(SECRET|TOKEN|PASSWORD|PRIVATE|API_KEY|ACCESS_KEY)/i.test(entry.key)) secretHits.push({ file, key: entry.key, raw: entry.raw, index: entry.index });
    }
  }
  if (secretHits.length) {
    for (const hit of secretHits) findings.push({
      id: `SECRET_EXPOSURE:${hit.file}:${hit.key}`, ruleId: "SECRET_EXPOSURE", title: "A secret-like value is exposed to the browser", severity: "blocker", category: "security",
      file: hit.file, line: lineAt(files[hit.file], hit.index), evidence: hit.raw.replace(/=.*/, "=[redacted]"), explanation: "Vite exposes VITE_-prefixed variables in the client bundle. Secret-like names indicate a credential may ship to every visitor.",
      impact: "Anyone can inspect the bundle and recover the credential.", fixSummary: "Move the value to a server-only environment variable and rotate it if it was ever public.", autofix: false,
    });
  } else {
    passed.push({ id: "SECRET_EXPOSURE", title: "No secret-like VITE_ variables found", category: "security" });
  }

  const severityRank: Record<Severity, number> = { blocker: 0, warning: 1 };
  findings.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  const blockers = findings.filter((finding) => finding.severity === "blocker").length;
  const warnings = findings.filter((finding) => finding.severity === "warning").length;
  const totalChecks = passed.length + blockers + warnings;
  const earned = passed.length + warnings * 0.25;
  const denominator = passed.length + warnings + blockers * 2;
  const score = totalChecks === 0 ? 0 : Math.round((100 * earned) / Math.max(denominator, 1));
  const ready = blockers === 0;
  const verdict: ScanReport["verdict"] = !ready ? "blocked" : warnings ? "almost" : "ready";

  const report: ScanReport = {
    ready, verdict, score, counts: { blockers, warnings, passed: passed.length }, findings, passed,
    files: Object.keys(files).sort(),
    stack: { frontend: hasReact && hasVite ? "React + Vite" : hasVite ? "Vite" : "Static web", backend: hasExpress ? "Express API" : serverPath ? "Node server" : "Not detected", target: renderService ? "Render" : "Render (blueprint missing)" },
    scannedAt: at,
    deploymentPreflight: skippedDeploymentPreflight(),
    documentationDrift: skippedDocumentationDrift(),
    architecture: generateArchitecture(files, { stack: {
      frontend: hasReact && hasVite ? "React + Vite" : hasVite ? "Vite" : "Static web",
      backend: hasExpress ? "Express API" : serverPath ? "Node server" : "Not detected",
      target: renderService ? "Render" : "Render (blueprint missing)",
    }, findings }),
    brainstormItems: [],
  };
  if (options.runDeploymentPreflight === true) report.deploymentPreflight = runDeploymentPreflight({ ...report, files });
  if (options.runDocumentationDrift === true) report.documentationDrift = checkDocumentationDrift(files, report.architecture.routes);
  report.brainstormItems = buildBrainstormItems(report.findings, report.documentationDrift);
  return report;
}

export function publicReport(report: ScanReport): ScanReport {
  return { ...report, findings: report.findings.map(({ repair: _repair, ...finding }) => ({ ...finding, autofix: finding.autofix && Boolean(_repair) })) };
}
