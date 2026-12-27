import type { Adapter } from "../types.js";
import { claudeAdapter } from "./claude.js";
import { codexAdapter } from "./codex.js";
import { glmAdapter } from "./glm.js";
import { moonshotAdapter } from "./moonshot.js";
import { openrouterAdapter } from "./openrouter.js";

export const adapters: Adapter[] = [
  openrouterAdapter,
  claudeAdapter,
  codexAdapter,
  glmAdapter,
  moonshotAdapter,
];

export const adapterIds: string[] = adapters.map((adapter) => adapter.id);

export function getAdapter(id: string): Adapter | undefined {
  return adapters.find((adapter) => adapter.id === id);
}
