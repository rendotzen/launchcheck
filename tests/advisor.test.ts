import { describe, expect, it } from "vitest";
import { ALLOWED_MODELS, generateBrief } from "../server/advisor.js";
import { DEMO_FILES } from "../server/engine/demo.js";
import { scanFiles } from "../server/engine/scanner.js";

describe("model policy", () => {
  it("allows only standard Kimi K3.1 Pro and DeepSeek V4.1 Flash", () => {
    expect(Object.keys(ALLOWED_MODELS).sort()).toEqual(["deepseek-v4p1-flash-1214", "kimi-latest"]);
    expect(Object.values(ALLOWED_MODELS).map((model) => model.label).sort()).toEqual(["DeepSeek V4.1 Flash", "Kimi K3.1 Pro"]);
  });

  it("rejects every Ultra-fast variant before any network call", async () => {
    const report = scanFiles(DEMO_FILES);
    for (const model of ["kimi-k3p1-pro-ultrafast", "deepseek-v4p1-flash-1214-ultrafast", "kimi-fast-latest", "gpt-6-astra"]) {
      await expect(generateBrief(model, report)).rejects.toMatchObject({ status: 400, code: "MODEL_NOT_ALLOWED" });
    }
  });
});
