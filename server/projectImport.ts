import { readdir, readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import type { FileMap } from "./engine/types.js";

/**
 * Intake policy shared with the upload picker (src/App.tsx) and the bundle
 * validator (server/index.ts). Keep the three in sync so any app that can be
 * imported through one path behaves the same through the others.
 */
const TEXT_FILE = /\.(json|jsonc|json5|ya?ml|toml|[cm]?[jt]sx?|css|s[ac]ss|less|html?|md|mdx|txt|text|patch|diff|py|pyi|go|rs|rb|php|java|kt|kts|scala|groovy|gradle|cs|fs|c|cc|cpp|cxx|h|hh|hpp|swift|dart|lua|r|jl|exs?|erl|hrl|clj|cljs|hs|ml|mli|sql|sh|bash|zsh|fish|ps1|bat|cmd|vue|svelte|astro|ejs|hbs|pug|jade|twig|liquid|jinja2?|erb|xml|svg|csv|tsv|ini|cfg|conf|properties|graphql|gql|proto|tf|hcl|mod|sum|gitignore|gitattributes|gitmodules|dockerignore|editorconfig|npmrc|yarnrc|nvmrc|babelrc|eslintrc|prettierrc|browserslistrc|pylintrc|stylelintrc)$/i;
/** Well-known source/config files that carry no extension or a special name. */
const SPECIAL_FILE = /^(?:Dockerfile(?:\.[A-Za-z0-9._-]+)?|Containerfile|Makefile|Procfile|Gemfile|Rakefile|Podfile|Justfile|Brewfile|Caddyfile|Vagrantfile|Fastfile|Appfile|Pipfile|LICENSE(?:\.[A-Za-z0-9._-]+)?|NOTICE|AUTHORS|README|CHANGELOG|CHANGES|HISTORY|CONTRIBUTING|CODEOWNERS|\.node-version|\.python-version|\.ruby-version|\.tool-versions)$/i;
/** Lockfiles are deterministic noise: huge, never edited, and useless for launch checks. */
const LOCK_FILE = /^(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|composer\.lock|Gemfile\.lock|Cargo\.lock|Pipfile\.lock)$/i;
const SKIP_DIR = /^(node_modules|\.git|dist|dist-server|coverage|\.next|vendor|__pycache__|\.venv|venv|target|build|out|obj|Pods|\.dart_tool|\.pytest_cache|\.mypy_cache|\.ruff_cache|\.turbo|\.parcel-cache|\.cache|\.idea|\.vscode)$/;
const MAX_FILES = 240;
const MAX_FILE_BYTES = 512_000;
const MAX_TOTAL_BYTES = 3_000_000;

export interface ImportedProject {
  name: string;
  description: string;
  files: FileMap;
  /** Stable content revision used by the browser's live-source watcher. */
  fingerprint?: string;
}

export class ProjectImportError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "PROJECT_IMPORT_FAILED") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function supportedFile(filePath: string): boolean {
  const base = path.posix.basename(filePath.replace(/\\/g, "/"));
  if (LOCK_FILE.test(base)) return false;
  return TEXT_FILE.test(base) || SPECIAL_FILE.test(base) || /^\.env\.(?:example|sample|template|production(?:\.local)?)$/i.test(base);
}

function projectNameFromFiles(files: FileMap, fallback: string): string {
  try {
    const pkg = JSON.parse(files["package.json"] ?? "{}") as { name?: unknown };
    if (typeof pkg.name === "string" && pkg.name.trim()) return pkg.name.trim().replace(/^@[^/]+\//, "").slice(0, 80);
  } catch { /* use fallback */ }
  return fallback.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-|-$/g, "") || "Imported project";
}

function redactEnvValue(file: string, content: string): string {
  if (/^\.env\.(?:example|sample|template)$/i.test(file)) return content;
  return content.split("\n").map((line) => {
    const match = line.match(/^(\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*)(.*)$/);
    if (!match) return line;
    if (/(SECRET|TOKEN|PASSWORD|PRIVATE|API_KEY|ACCESS_KEY)/i.test(match[2])) return `${match[1]}[redacted]`;
    return line;
  }).join("\n");
}

function directoryFingerprint(entries: string[]): string {
  return createHash("sha256").update([...entries].sort().join("\n")).digest("hex");
}

function contentFingerprint(relativePath: string, content: string): string {
  return `${relativePath}:${createHash("sha256").update(content).digest("hex")}`;
}

function githubFingerprint(owner: string, repo: string, branch: string, metadata: { pushed_at?: unknown; updated_at?: unknown }): string {
  const revision = typeof metadata.pushed_at === "string" && metadata.pushed_at
    ? metadata.pushed_at
    : typeof metadata.updated_at === "string" ? metadata.updated_at : "";
  return createHash("sha256")
    .update(`github:${owner.toLowerCase()}/${repo.toLowerCase()}:${branch}:${revision}`)
    .digest("hex");
}

async function resolveLocalDirectory(directoryInput: string): Promise<string> {
  const raw = directoryInput.trim();
  if (!raw || !path.isAbsolute(raw)) throw new ProjectImportError("Enter an absolute folder path, for example /home/you/projects/app.");
  const directory = path.resolve(raw);
  let root;
  try { root = await stat(directory); } catch { throw new ProjectImportError("That folder path does not exist on the machine running Spec Screen."); }
  if (!root.isDirectory()) throw new ProjectImportError("That path is not a directory.");
  return directory;
}

/** Read a local project directory. This function is only called after the API verifies a loopback request. */
export async function importLocalProject(directoryInput: string): Promise<ImportedProject> {
  const directory = await resolveLocalDirectory(directoryInput);

  const files: FileMap = {};
  const fingerprintEntries: string[] = [];
  let count = 0;
  let total = 0;
  let skipped = 0;

  async function walk(current: string, relative = "") {
    const entries = await readdir(current, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (SKIP_DIR.test(entry.name)) continue;
        await walk(path.join(current, entry.name), rel);
        continue;
      }
      if (!entry.isFile() || !supportedFile(rel)) continue;
      if (count >= MAX_FILES) throw new ProjectImportError(`A project can contain at most ${MAX_FILES} source and configuration files.`);
      const fullPath = path.join(current, entry.name);
      const info = await stat(fullPath);
      if (info.size > MAX_FILE_BYTES) { skipped += 1; continue; }
      const rawText = await readFile(fullPath, "utf8");
      if (rawText.includes("\0")) { skipped += 1; continue; }
      fingerprintEntries.push(contentFingerprint(rel, rawText));
      const text = redactEnvValue(rel, rawText);
      total += Buffer.byteLength(text, "utf8");
      if (total > MAX_TOTAL_BYTES) throw new ProjectImportError("The project is larger than 3 MB. Include only source and configuration files.");
      files[rel] = text;
      count += 1;
    }
  }

  await walk(directory);
  if (count === 0) throw new ProjectImportError("No supported source or configuration files were found in that folder.");
  const fallback = path.basename(directory) || "Local project";
  return {
    name: projectNameFromFiles(files, fallback),
    description: `Local folder · ${fallback} · ${count} files scanned in memory.${skipped > 0 ? ` ${skipped} oversized or binary files skipped.` : ""}`,
    files,
    fingerprint: directoryFingerprint(fingerprintEntries),
  };
}

/** Content-exact change detector for a connected local folder. It catches same-size edits even when mtimes are preserved. */
export async function fingerprintLocalProject(directoryInput: string): Promise<{ fingerprint: string; fileCount: number }> {
  const directory = await resolveLocalDirectory(directoryInput);
  const entries: string[] = [];

  async function walk(current: string, relative = "") {
    const children = await readdir(current, { withFileTypes: true });
    children.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of children) {
      if (entry.isSymbolicLink()) continue;
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (SKIP_DIR.test(entry.name)) continue;
        await walk(path.join(current, entry.name), rel);
        continue;
      }
      if (!entry.isFile() || !supportedFile(rel)) continue;
      if (entries.length >= MAX_FILES) throw new ProjectImportError(`A project can contain at most ${MAX_FILES} source and configuration files.`);
      const info = await stat(path.join(current, entry.name));
      if (info.size > MAX_FILE_BYTES) continue;
      const rawText = await readFile(path.join(current, entry.name), "utf8");
      if (rawText.includes("\0")) continue;
      entries.push(contentFingerprint(rel, rawText));
    }
  }

  await walk(directory);
  if (entries.length === 0) throw new ProjectImportError("No supported source or configuration files were found in that folder.");
  return { fingerprint: directoryFingerprint(entries), fileCount: entries.length };
}

export type GitHubInput = { kind: "repo"; owner: string; repo: string } | { kind: "profile"; owner: string };

export function parseGitHubInput(input: string): GitHubInput | null {
  const value = input.trim();
  if (!value || value.length > 300) return null;
  const repoMatch = value.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i)
    ?? value.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (repoMatch) {
    const owner = repoMatch[1];
    const repo = repoMatch[2];
    if (!owner || !repo || owner === "." || owner === ".." || repo === "." || repo === "..") return null;
    return { kind: "repo", owner, repo };
  }
  const profileMatch = value.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/?$/i);
  if (profileMatch && profileMatch[1] !== "." && profileMatch[1] !== "..") return { kind: "profile", owner: profileMatch[1] };
  return null;
}

export function parseGitHubRepoUrl(input: string): { owner: string; repo: string } | null {
  const parsed = parseGitHubInput(input);
  return parsed?.kind === "repo" ? { owner: parsed.owner, repo: parsed.repo } : null;
}

export interface GitHubRepoSummary {
  fullName: string;
  name: string;
  description: string;
  defaultBranch: string;
  htmlUrl: string;
  updatedAt: string;
  fork: boolean;
}

/** List public repositories for a GitHub profile so the user can choose one. */
export async function listGitHubRepositories(profileUrl: string, options: GitHubImportOptions = {}): Promise<{ owner: string; repos: GitHubRepoSummary[] }> {
  const parsed = parseGitHubInput(profileUrl);
  if (!parsed || parsed.kind !== "profile") throw new ProjectImportError("Enter a GitHub profile URL such as https://github.com/owner.");
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = options.token ?? process.env.GITHUB_TOKEN?.trim();
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "Spec Screen", "X-GitHub-Api-Version": "2022-11-28" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetchChecked(fetchImpl, `https://api.github.com/users/${parsed.owner}/repos?sort=updated&per_page=30&type=public`, headers, "profile repositories");
  const payload = await response.json() as unknown;
  if (!Array.isArray(payload)) throw new ProjectImportError("GitHub returned an unexpected profile repository list.", 502, "GITHUB_INVALID_RESPONSE");
  const repos = payload.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .filter((item) => typeof item.full_name === "string" && typeof item.html_url === "string")
    .slice(0, 24)
    .map((item) => ({
      fullName: String(item.full_name),
      name: typeof item.name === "string" ? item.name : String(item.full_name).split("/").pop() ?? "",
      description: typeof item.description === "string" ? item.description.slice(0, 200) : "",
      defaultBranch: typeof item.default_branch === "string" ? item.default_branch : "main",
      htmlUrl: String(item.html_url),
      updatedAt: typeof item.updated_at === "string" ? item.updated_at : "",
      fork: item.fork === true,
    }));
  if (repos.length === 0) throw new ProjectImportError("That GitHub profile has no public repositories to import.", 404, "GITHUB_NO_REPOS");
  return { owner: parsed.owner, repos };
}

interface FetchLike {
  (input: string | URL | Request, init?: RequestInit): Promise<Response>;
}

export interface GitHubImportOptions {
  fetchImpl?: FetchLike;
  token?: string;
}

function githubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "Spec Screen",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchChecked(fetchImpl: FetchLike, url: string, headers: Record<string, string>, label: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ProjectImportError(`Could not reach GitHub while loading ${label}.`, 502, "GITHUB_UNAVAILABLE");
  }
  if (response.status === 404) throw new ProjectImportError(`GitHub repository or ${label} was not found. Check that it is public and the URL is correct.`, 404, "GITHUB_NOT_FOUND");
  if (response.status === 403 || response.status === 429) throw new ProjectImportError("GitHub rate-limited this import. Try again later or upload the files instead.", 429, "GITHUB_RATE_LIMITED");
  if (!response.ok) throw new ProjectImportError(`GitHub returned HTTP ${response.status} while loading ${label}.`, 502, "GITHUB_REQUEST_FAILED");
  return response;
}

/** Import a public GitHub repository from its URL without storing credentials. */
export async function importGitHubProject(repoUrl: string, options: GitHubImportOptions = {}): Promise<ImportedProject> {
  const parsed = parseGitHubRepoUrl(repoUrl);
  if (!parsed) throw new ProjectImportError("Enter a GitHub repository URL such as https://github.com/owner/repo.");
  const { owner, repo } = parsed;
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = options.token ?? process.env.GITHUB_TOKEN?.trim();
  const headers = githubHeaders(token);

  const repoResponse = await fetchChecked(fetchImpl, `https://api.github.com/repos/${owner}/${repo}`, headers, "repository metadata");
  const metadata = await repoResponse.json() as { default_branch?: unknown; name?: unknown; description?: unknown; pushed_at?: unknown; updated_at?: unknown };
  const branch = typeof metadata.default_branch === "string" && metadata.default_branch ? metadata.default_branch : "main";
  const treeResponse = await fetchChecked(fetchImpl, `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, headers, "file tree");
  const tree = await treeResponse.json() as { tree?: Array<{ path?: unknown; type?: unknown; size?: unknown }>; truncated?: unknown };
  const entries = Array.isArray(tree.tree) ? tree.tree : [];
  const selected = entries.filter((entry) => entry.type === "blob" && typeof entry.path === "string"
    && supportedFile(entry.path) && !entry.path.split("/").some((part) => SKIP_DIR.test(part))
    && (typeof entry.size !== "number" || entry.size <= MAX_FILE_BYTES))
    .slice(0, MAX_FILES) as Array<{ path: string; size?: number }>;
  if (selected.length === 0) throw new ProjectImportError("No supported source or configuration files were found in that GitHub repository.");

  const files: FileMap = {};
  let total = 0;
  let cursor = 0;
  async function worker() {
    while (cursor < selected.length) {
      const entry = selected[cursor++];
      const encodedPath = entry.path.split("/").map(encodeURIComponent).join("/");
      const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${encodedPath}`;
      const response = await fetchImpl(rawUrl, { headers: { "User-Agent": "Spec Screen" }, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new ProjectImportError(`GitHub returned HTTP ${response.status} for ${entry.path}.`, 502, "GITHUB_FILE_FAILED");
      const rawText = await response.text();
      if (rawText.includes("\0")) continue;
      const text = redactEnvValue(entry.path, rawText);
      total += Buffer.byteLength(text, "utf8");
      if (total > MAX_TOTAL_BYTES) throw new ProjectImportError("The repository exceeds the 3 MB project bundle limit.", 400, "PROJECT_TOO_LARGE");
      files[entry.path] = text;
    }
  }
  try { await Promise.all(Array.from({ length: Math.min(6, selected.length) }, () => worker())); }
  catch (error) {
    if (error instanceof ProjectImportError) throw error;
    throw new ProjectImportError("A GitHub file could not be downloaded. Try again or upload the files instead.", 502, "GITHUB_FILE_FAILED");
  }
  if (Object.keys(files).length === 0) throw new ProjectImportError("No supported source files were downloaded from GitHub.");
  const fallback = typeof metadata.name === "string" ? metadata.name : repo;
  return {
    name: projectNameFromFiles(files, fallback),
    description: `GitHub · ${owner}/${repo} · ${Object.keys(files).length} files imported in memory.`,
    files,
    fingerprint: githubFingerprint(owner, repo, branch, metadata),
  };
}

/** Cheap revision check for a connected GitHub repository. Uses one metadata request and the default branch's push timestamp. */
export async function fingerprintGitHubProject(repoUrl: string, options: GitHubImportOptions = {}): Promise<{ fingerprint: string; branch: string; updatedAt: string | null }> {
  const parsed = parseGitHubRepoUrl(repoUrl);
  if (!parsed) throw new ProjectImportError("Enter a GitHub repository URL such as https://github.com/owner/repo.");
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = options.token ?? process.env.GITHUB_TOKEN?.trim();
  const response = await fetchChecked(fetchImpl, `https://api.github.com/repos/${parsed.owner}/${parsed.repo}`, githubHeaders(token), "repository metadata");
  const metadata = await response.json() as { default_branch?: unknown; pushed_at?: unknown; updated_at?: unknown };
  const branch = typeof metadata.default_branch === "string" && metadata.default_branch ? metadata.default_branch : "main";
  const updatedAt = typeof metadata.pushed_at === "string" && metadata.pushed_at
    ? metadata.pushed_at
    : typeof metadata.updated_at === "string" ? metadata.updated_at : null;
  return {
    fingerprint: githubFingerprint(parsed.owner, parsed.repo, branch, metadata),
    branch,
    updatedAt,
  };
}
