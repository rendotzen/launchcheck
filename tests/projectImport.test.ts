import { mkdtemp, mkdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fingerprintGitHubProject, fingerprintLocalProject, importGitHubProject, importLocalProject, listGitHubRepositories, parseGitHubInput, parseGitHubRepoUrl } from "../server/projectImport.js";

const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))); });

describe("project intake", () => {
  it("parses repository URLs without allowing arbitrary hosts", () => {
    expect(parseGitHubRepoUrl("https://github.com/acme/tasklight")).toEqual({ owner: "acme", repo: "tasklight" });
    expect(parseGitHubRepoUrl("github.com/acme/tasklight.git")).toEqual({ owner: "acme", repo: "tasklight" });
    expect(parseGitHubRepoUrl("acme/tasklight")).toEqual({ owner: "acme", repo: "tasklight" });
    expect(parseGitHubRepoUrl("https://github.com/acme")).toBeNull();
    expect(parseGitHubRepoUrl("https://evil.example/acme/tasklight")).toBeNull();
    expect(parseGitHubRepoUrl("file:///etc/passwd")).toBeNull();
    expect(parseGitHubInput("https://github.com/acme")).toEqual({ kind: "profile", owner: "acme" });
    expect(parseGitHubInput("https://github.com/acme/tasklight")).toEqual({ kind: "repo", owner: "acme", repo: "tasklight" });
  });

  it("lists repositories from a GitHub profile for selection", async () => {
    const fetchImpl = async (input: string | URL | Request) => {
      expect(String(input)).toContain("https://api.github.com/users/acme/repos");
      return new Response(JSON.stringify([
        { full_name: "acme/tasklight", name: "tasklight", description: "Task board", default_branch: "main", html_url: "https://github.com/acme/tasklight", updated_at: "2026-12-20T00:00:00Z", fork: false },
        { full_name: "acme/other", name: "other", description: null, default_branch: "master", html_url: "https://github.com/acme/other", updated_at: "2026-12-19T00:00:00Z", fork: true },
      ]), { status: 200 });
    };
    const result = await listGitHubRepositories("https://github.com/acme", { fetchImpl });
    expect(result.owner).toBe("acme");
    expect(result.repos).toHaveLength(2);
    expect(result.repos[0]).toMatchObject({ fullName: "acme/tasklight", defaultBranch: "main", description: "Task board" });
    expect(result.repos[1]).toMatchObject({ fullName: "acme/other", fork: true, description: "" });
  });

  it("imports any polyglot app, including extensionless and non-Node sources", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "launchcheck-polyglot-"));
    directories.push(directory);
    await mkdir(path.join(directory, "src"), { recursive: true });
    await mkdir(path.join(directory, "__pycache__"), { recursive: true });
    await mkdir(path.join(directory, "build"), { recursive: true });
    await mkdir(path.join(directory, ".venv", "lib"), { recursive: true });
    await writeFile(path.join(directory, "app.py"), "from flask import Flask\n");
    await writeFile(path.join(directory, "requirements.txt"), "flask==3.0.0\n");
    await writeFile(path.join(directory, "Dockerfile"), "FROM python:3.12-slim\n");
    await writeFile(path.join(directory, "Makefile"), "run:\n\tpython app.py\n");
    await writeFile(path.join(directory, "LICENSE"), "MIT\n");
    await writeFile(path.join(directory, "go.mod"), "module example.com/x\n");
    await writeFile(path.join(directory, "src", "main.rs"), "fn main() {}\n");
    await writeFile(path.join(directory, ".env.sample"), "APP_NAME=\n");
    await writeFile(path.join(directory, "package-lock.json"), "{\"lockfileVersion\": 3}\n");
    await writeFile(path.join(directory, "__pycache__", "app.cpython-312.pyc.txt"), "cache\n");
    await writeFile(path.join(directory, "build", "output.js"), "compiled\n");
    await writeFile(path.join(directory, ".venv", "lib", "dep.py"), "dependency\n");

    const imported = await importLocalProject(directory);
    expect(Object.keys(imported.files).sort()).toEqual([
      ".env.sample", "Dockerfile", "LICENSE", "Makefile", "app.py", "go.mod", "requirements.txt", "src/main.rs",
    ]);
    expect(imported.files["package-lock.json"]).toBeUndefined();
    expect(imported.files[".venv/lib/dep.py"]).toBeUndefined();
    expect(imported.files["build/output.js"]).toBeUndefined();

    const status = await fingerprintLocalProject(directory);
    expect(status.fileCount).toBe(8);
    expect(status.fingerprint).toBe(imported.fingerprint);
  });

  it("skips oversized and binary files instead of rejecting the whole import", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "launchcheck-tolerant-"));
    directories.push(directory);
    await writeFile(path.join(directory, "package.json"), JSON.stringify({ name: "tolerant", scripts: { start: "node server.js" } }));
    await writeFile(path.join(directory, "server.js"), "console.log('ok');\n");
    await writeFile(path.join(directory, "huge.js"), "x".repeat(600_000));
    await writeFile(path.join(directory, "binary.js"), "a\0b\0c");

    const imported = await importLocalProject(directory);
    expect(Object.keys(imported.files).sort()).toEqual(["package.json", "server.js"]);
    expect(imported.description).toContain("2 oversized or binary files skipped");

    const status = await fingerprintLocalProject(directory);
    expect(status.fileCount).toBe(2);
    expect(status.fingerprint).toBe(imported.fingerprint);
  });

  it("imports a local folder while skipping dependencies, symlinks, and real env secrets", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "launchcheck-project-"));
    directories.push(directory);
    await mkdir(path.join(directory, "src"), { recursive: true });
    await mkdir(path.join(directory, "node_modules", "dep"), { recursive: true });
    await writeFile(path.join(directory, "package.json"), JSON.stringify({ name: "@acme/tasklight", scripts: { build: "vite build" } }));
    await writeFile(path.join(directory, "src", "App.jsx"), "export default function App() { return null; }\n");
    await writeFile(path.join(directory, "node_modules", "dep", "index.js"), "ignored\n");
    await writeFile(path.join(directory, ".env"), "DATABASE_PASSWORD=never-import-this\n");
    await writeFile(path.join(directory, ".env.production"), "VITE_API_URL=http://localhost:3000\nVITE_API_TOKEN=secret-value\n");

    const imported = await importLocalProject(directory);
    expect(imported.name).toBe("tasklight");
    expect(Object.keys(imported.files)).toEqual(expect.arrayContaining(["package.json", "src/App.jsx", ".env.production"]));
    expect(imported.files["node_modules/dep/index.js"]).toBeUndefined();
    expect(imported.files[".env"]).toBeUndefined();
    expect(imported.files[".env.production"]).toContain("VITE_API_URL=http://localhost:3000");
    expect(imported.files[".env.production"]).toContain("VITE_API_TOKEN=[redacted]");
    expect(JSON.stringify(imported.files)).not.toContain("secret-value");

    const before = await fingerprintLocalProject(directory);
    expect(before.fingerprint).toBe(imported.fingerprint);
    expect(before.fileCount).toBe(3);
    await writeFile(path.join(directory, "src", "App.jsx"), "export default function App() { return <main>Live edit</main>; }\n");
    const after = await fingerprintLocalProject(directory);
    expect(after.fingerprint).not.toBe(before.fingerprint);

    // Content hashing must catch an edit even when size and modification time are preserved.
    const appPath = path.join(directory, "src", "App.jsx");
    const beforePreservedMtime = await stat(appPath);
    await writeFile(appPath, "export default function App() { return <main>Live test</main>; }\n");
    await utimes(appPath, beforePreservedMtime.atime, beforePreservedMtime.mtime);
    const preservedMtimeEdit = await fingerprintLocalProject(directory);
    expect(preservedMtimeEdit.fingerprint).not.toBe(after.fingerprint);
  });

  it("imports a public GitHub repository through fixed GitHub hosts", async () => {
    const urls: string[] = [];
    const fetchImpl = async (input: string | URL | Request) => {
      const url = String(input);
      urls.push(url);
      if (url === "https://api.github.com/repos/acme/tasklight") return new Response(JSON.stringify({ name: "tasklight", default_branch: "main", pushed_at: "2026-12-20T12:00:00Z" }), { status: 200 });
      if (url.includes("/git/trees/main")) return new Response(JSON.stringify({ tree: [
        { path: "package.json", type: "blob", size: 50 },
        { path: "server/index.js", type: "blob", size: 80 },
        { path: "node_modules/dep/index.js", type: "blob", size: 10 },
      ] }), { status: 200 });
      if (url.includes("raw.githubusercontent.com")) return new Response(url.endsWith("package.json") ? '{"name":"tasklight","scripts":{"build":"vite build"}}' : "module.exports = {};\n", { status: 200 });
      return new Response("missing", { status: 404 });
    };
    const imported = await importGitHubProject("https://github.com/acme/tasklight", { fetchImpl });
    expect(imported.name).toBe("tasklight");
    expect(Object.keys(imported.files).sort()).toEqual(["package.json", "server/index.js"]);
    expect(imported.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(urls.every((url) => url.startsWith("https://api.github.com/") || url.startsWith("https://raw.githubusercontent.com/"))).toBe(true);
  });

  it("checks a GitHub repository's live revision without downloading files", async () => {
    const urls: string[] = [];
    let pushedAt = "2026-12-20T12:00:00Z";
    const fetchImpl = async (input: string | URL | Request) => {
      const url = String(input);
      urls.push(url);
      if (url === "https://api.github.com/repos/acme/tasklight") {
        return new Response(JSON.stringify({ default_branch: "main", pushed_at: pushedAt }), { status: 200 });
      }
      return new Response("missing", { status: 404 });
    };
    const first = await fingerprintGitHubProject("https://github.com/acme/tasklight", { fetchImpl });
    expect(first.branch).toBe("main");
    expect(first.updatedAt).toBe(pushedAt);
    expect(first.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(urls).toEqual(["https://api.github.com/repos/acme/tasklight"]);

    pushedAt = "2026-12-21T08:30:00Z";
    const second = await fingerprintGitHubProject("https://github.com/acme/tasklight", { fetchImpl });
    expect(second.fingerprint).not.toBe(first.fingerprint);
  });
});
