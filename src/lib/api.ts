import type { AdvisorBrief, DemoResponse, FixResponse, ModelInfo, ScanReport } from "../types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "The request could not be completed.") as Error & { code?: string };
    error.code = data.code;
    throw error;
  }
  return data as T;
}

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  health: () => request<{ status: string; aiConfigured: boolean; allowedModels: ModelInfo[] }>("/api/health"),
  demo: () => request<DemoResponse>("/api/demo"),
  scan: (files: Record<string,string>) => request<{ report: ScanReport; files: string[] }>("/api/scan", json({ files })),
  fix: (files: Record<string,string>) => request<FixResponse>("/api/fix", json({ files })),
  advisor: (files: Record<string,string>, model: string) => request<{ brief: AdvisorBrief }>("/api/advisor", json({ files, model })),
};
