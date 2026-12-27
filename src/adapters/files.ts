import { readFile } from "node:fs/promises";

export type JsonFileResult =
  | { ok: true; value: unknown }
  | { ok: false; kind: "missing" | "invalid" | "unreadable" };

export async function readJsonFile(filePath: string): Promise<JsonFileResult> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return { ok: false, kind: "missing" };
    return { ok: false, kind: "unreadable" };
  }
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false, kind: "invalid" };
  }
}

export function fileProblem(kind: "missing" | "invalid" | "unreadable", label: string): string {
  if (kind === "missing") return `no credentials found (${label})`;
  if (kind === "invalid") return `corrupt credentials file (${label})`;
  return `cannot read credentials file (${label})`;
}
