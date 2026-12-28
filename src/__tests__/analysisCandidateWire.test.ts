import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rustEnumVariants, rustStructWireFields } from "@/__tests__/rustEnum";
import { rustFile, SRC } from "@/__tests__/walk";

const RUST = rustFile("engine", "types.rs");
const ENGINE_TS = join(SRC, "entities", "engine", "api", "rust-types.ts");
const EVENTS_TS = join(SRC, "entities", "analysis", "api", "events.ts");

function tsTypeFields(file: string, name: string): string[] {
  const source = readFileSync(file, "utf8");
  const head = new RegExp(`(?:export )?type ${name} = \\{`);
  const match = head.exec(source);
  if (!match) throw new Error(`${file} に ${name} の宣言が無い`);
  const body = source.slice(match.index + match[0].length);
  return body
    .slice(0, body.indexOf("}"))
    .split(/[\n;]/)
    .filter((line) => !/^\s*(?:\/\/|\*|\/\*)/.test(line))
    .map((line) => /^\s*(\w+)\??:/.exec(line)?.[1])
    .filter((field): field is string => field !== undefined);
}

function tsEvaluationKinds(): string[] {
  const source = readFileSync(ENGINE_TS, "utf8");
  const line = /type EvaluationKind =([^;]*);/.exec(source)?.[1];
  if (!line) throw new Error("EvaluationKind の宣言が無い");
  return [...line.matchAll(/"(\w+)"|\{ (\w+):/g)].map((m) => m[1] ?? m[2]!);
}

const WIRE_TYPES = [
  { rust: "AnalysisCandidate", ts: "AnalysisCandidate", file: ENGINE_TS },
  { rust: "AnalysisResult", ts: "AnalysisResult", file: ENGINE_TS },
  { rust: "Evaluation", ts: "Evaluation", file: ENGINE_TS },
  { rust: "AnalysisUpdate", ts: "AnalysisEvent", file: EVENTS_TS },
] as const;

describe("候補手の受け渡し", () => {
  it.each(WIRE_TYPES)("$rust の欄が TS の $ts と同じ名前", ({ rust, ts, file }) => {
    const rustFields = rustStructWireFields(RUST, rust);
    expect(rustFields.length, "Rust の欄を拾えていない").toBeGreaterThan(1);

    expect(
      tsTypeFields(file, ts).sort(),
      `Rust の ${rust} と TS の ${ts} の欄が食い違う。片方にだけ足していないか`,
    ).toEqual([...rustFields].sort());
  });

  it("評価値の読み方（EvaluationKind）の種類が同じ", () => {
    const rust = rustEnumVariants(RUST, "EvaluationKind");
    expect(rust.length, "バリアントを拾えていない").toBeGreaterThan(2);

    expect(tsEvaluationKinds().sort()).toEqual([...rust].sort());
  });
});
