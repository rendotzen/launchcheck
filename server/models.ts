/** Standard models only. Ultra-fast variants are intentionally excluded. */
export const ALLOWED_MODELS = {
  "kimi-latest": {
    id: "kimi-latest",
    label: "Kimi K3.1 Pro",
    vendor: "Moonshot AI",
    note: "Standard · balanced depth",
  },
  "deepseek-v4p1-flash-1214": {
    id: "deepseek-v4p1-flash-1214",
    label: "DeepSeek V4.1 Flash",
    vendor: "DeepSeek",
    note: "Standard · fast triage",
  },
} as const;

export type AllowedModelId = keyof typeof ALLOWED_MODELS;
export const ALLOWED_MODEL_IDS = Object.keys(ALLOWED_MODELS) as AllowedModelId[];
export const MODEL_LIST = Object.values(ALLOWED_MODELS);

export function isAllowedModel(model: unknown): model is AllowedModelId {
  return typeof model === "string" && Object.prototype.hasOwnProperty.call(ALLOWED_MODELS, model);
}
