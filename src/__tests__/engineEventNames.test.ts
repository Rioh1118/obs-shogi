import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "@/__tests__/walk";

const SINK = "src-tauri/src/engine/commands/analysis.rs";
const NAMES = [
  "src/entities/engine/api/eventNames.ts",
  "src/entities/analysis/api/eventNames.ts",
  "src/entities/mate-search/api/eventNames.ts",
];

describe("エンジンの通知の綴り", () => {
  const source = readFileSync(join(REPO_ROOT, SINK), "utf8");
  const emitted = [...source.matchAll(/\.emit\("([^"]+)"/g)].map((m) => m[1]);

  const listened = NAMES.flatMap((names) =>
    [...readFileSync(join(REPO_ROOT, names), "utf8").matchAll(/: "([a-z-]+)"/g)].map((m) => m[1]),
  );

  test("走査が空振りしていない", () => {
    expect(emitted.length).toBeGreaterThan(0);
    expect(listened.length).toBeGreaterThan(0);
  });

  test("購読している綴りは全部 Rust が emit し、emit している綴りは全部購読している", () => {
    expect([...emitted].sort()).toEqual([...listened].sort());
  });
});
