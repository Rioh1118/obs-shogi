import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const BASELINE = 177;

const MIN_SCANNED = 150;

const MARKER = "satisfies typeof import(";

interface MockCall {
  file: string;
  text: string;
}

function mockCallsIn(file: string, body: string): MockCall[] {
  const calls: MockCall[] = [];
  const needle = "vi.mock(";

  for (let at = body.indexOf(needle); at >= 0; at = body.indexOf(needle, at + 1)) {
    let depth = 0;
    let end = -1;
    for (let i = at + needle.length - 1; i < body.length; i++) {
      const ch = body[i];
      if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end < 0) continue;
    calls.push({ file, text: body.slice(at, end + 1) });
  }

  return calls;
}

function hasFactory(text: string): boolean {
  return /,\s*(?:async\s+)?\([^)]*\)\s*=>/.test(text) || /,\s*(?:async\s+)?function\b/.test(text);
}

const SELF = "src/__tests__/viMockShape.test.ts";

function scan(): { total: number; unmarked: string[] } {
  const calls = tsFiles(SRC)
    .map((file) => relative(REPO_ROOT, file))
    .filter((file) => file !== SELF)
    .flatMap((file) => mockCallsIn(file, codeOf(readFileSync(join(REPO_ROOT, file), "utf8"))))
    .filter((call) => hasFactory(call.text));

  return {
    total: calls.length,
    unmarked: calls.filter((call) => !call.text.includes(MARKER)).map((call) => call.file),
  };
}

describe("`vi.mock` の差し替え", () => {
  it("走査が対象を見つけている", () => {
    expect(scan().total).toBeGreaterThan(MIN_SCANNED);
  });

  it("`satisfies` の注記が無い差し替えが増えていない", () => {
    const { unmarked } = scan();

    expect(
      unmarked.length,
      `\`vi.mock\` のファクトリに \`${MARKER}…")\` が無いものが ${unmarked.length} 件ある` +
        `（基準 ${BASELINE}）。差し替える先の形と結び付いていないので、` +
        `export を増やしても改名しても tsc は落ちない。\n` +
        `増えたなら、足した側に注記を書くこと。減ったなら BASELINE を下げること。\n` +
        `直近: ${[...new Set(unmarked)].slice(0, 5).join(", ")}`,
    ).toBe(BASELINE);
  });
});
