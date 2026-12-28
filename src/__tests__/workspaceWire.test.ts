import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rustFile, SRC } from "@/__tests__/walk";

const names = (source: string, pattern: RegExp) =>
  Object.fromEntries([...source.matchAll(pattern)].map((m) => [m[1], m[2]]));

describe("ワークスペースの線", () => {
  it("イベント名の綴りが揃っている", () => {
    const rust = names(
      readFileSync(rustFile("workspace", "events.rs"), "utf8"),
      /pub const (EVT_\w+): &str = "([^"]+)"/g,
    );
    const ts = names(
      readFileSync(join(SRC, "entities", "file-tree", "api", "events.ts"), "utf8"),
      /const (EVT_\w+) = "([^"]+)"/g,
    );

    expect(Object.keys(rust)).toHaveLength(2);
    expect(ts).toEqual(rust);
  });
});
