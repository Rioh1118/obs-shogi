import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, workflowFiles } from "@/__tests__/walk";

const PYTHON_STEP = /\bpython3?\s+-c\b/;

const FILE_CALL = /\b(read_text|write_text|open)\s*\(/g;

type Call = { where: string; line: number; text: string };

function fileCalls(): Call[] {
  return workflowFiles().flatMap((file) => {
    const source = readFileSync(file, "utf8");
    if (!PYTHON_STEP.test(source)) return [];

    const where = relative(REPO_ROOT, file);
    return [...source.matchAll(FILE_CALL)].map((match) => {
      const start = match.index + match[0].length;
      let depth = 1;
      let end = start;
      while (end < source.length && depth > 0) {
        if (source[end] === "(") depth += 1;
        if (source[end] === ")") depth -= 1;
        end += 1;
      }
      return {
        where,
        line: source.slice(0, match.index).split("\n").length,
        text: `${match[1]}(${source.slice(start, end - 1)}`,
      };
    });
  });
}

describe("ワークフローの Python が符号化をランナー任せにしない", () => {
  it("読み書きの呼び出しを実際に拾えている", () => {
    expect(
      fileCalls().length,
      "ワークフローから Python の読み書きを1つも拾えていない",
    ).toBeGreaterThan(1);
  });

  it("ワークフローを1つ以上読めている", () => {
    expect(workflowFiles().length).toBeGreaterThan(0);
  });

  it("ファイルを読み書きする呼び出しが encoding を明示している", () => {
    const bare = fileCalls().filter((call) => !/\bencoding\s*=/.test(call.text));

    expect(
      bare.map((call) => `${call.where}:${call.line} ${call.text.replace(/\s+/g, " ")}`),
      [
        "windows-latest の既定は cp1252 で、日本語コメントを持つソースを読むと",
        "UnicodeDecodeError になる（Windows のジョブだけが落ちる）。",
        "read_text / write_text / open に encoding='utf-8' を渡すこと。",
      ].join("\n"),
    ).toEqual([]);
  });
});
