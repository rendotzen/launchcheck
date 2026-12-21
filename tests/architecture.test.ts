import { describe, expect, it } from "vitest";
import { DEMO_FILES } from "../server/engine/demo.js";
import { scanFiles } from "../server/engine/scanner.js";

describe("project architecture", () => {
  it("generates a deterministic Mermaid graph from real bundle evidence", () => {
    const report = scanFiles(DEMO_FILES);
    expect(report.architecture.mermaid).toContain("flowchart LR");
    expect(report.architecture.mermaid).toContain("GET /healthz");
    expect(report.architecture.mermaid).toContain("GET /api/tasks");
    expect(report.architecture.mermaid).toContain("POST /api/tasks");
    expect(report.architecture.mermaid).toContain("Render web service");
    expect(report.architecture.routes.map((route) => `${route.method} ${route.path}`)).toEqual(expect.arrayContaining([
      "GET /healthz", "GET /api/tasks", "POST /api/tasks",
    ]));
    expect(report.architecture.summary).toMatch(/React \+ Vite/);
    expect(report.architecture.features).toEqual(expect.arrayContaining(["React + Vite client", "Express API server", "Render deployment blueprint"]));
  });

  it("escapes bundle-derived labels before placing them in Mermaid", () => {
    const files = {
      ...DEMO_FILES,
      "server/index.js": DEMO_FILES["server/index.js"].replace("app.get('/healthz'", "app.get('/api/<img src=x onerror=alert(1)>'"),
    };
    const report = scanFiles(files);
    expect(report.architecture.mermaid).not.toContain("<img");
    expect(report.architecture.mermaid).toContain("GET /api/'img");
  });
});
